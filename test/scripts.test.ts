import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  DESCREVER_ELEMENTO,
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

// ---------- raio-x: a trava de privacidade ----------

const trecho = (expressao: string, el: unknown): unknown => runInNewContext(`${DESCREVER_ELEMENTO}\n${expressao}`, { el });

test('raio-x: descrever mostra a estrutura e esconde o que pode ser conteúdo', () => {
  const el = {
    tagName: 'DIV',
    id: 'prompt-textarea',
    attributes: [
      { name: 'data-testid', value: 'stop-button' },
      { name: 'data-message-author-role', value: 'assistant' },
      // fora da lista: só o nome, mesmo com cara de identificador
      { name: 'data-titulo', value: 'Conversa' },
      { name: 'data-message-id', value: '0f8c2a9e-1b7d-4c3a-9e2f-5d6b7a8c9d0e' },
      // na lista, mas o valor tem espaço: também só o nome
      { name: 'role', value: 'Fulano de Tal' },
      { name: 'aria-label', value: 'Conversa secreta' },
      { name: 'class', value: 'x' },
    ],
    classList: ['font-claude-response', 'group'],
  };
  assert.equal(
    trecho('descrever(el)', el),
    'div#prompt-textarea[data-testid=stop-button][data-message-author-role=assistant][data-titulo][data-message-id][role].font-claude-response.group',
  );
});

test('raio-x: id com espaço ou comprido demais não aparece', () => {
  const base = { tagName: 'SECTION', attributes: [], classList: [] };
  assert.equal(trecho('descrever(el)', { ...base, id: 'Conversa secreta' }), 'section');
  assert.equal(trecho('descrever(el)', { ...base, id: 'a'.repeat(41) }), 'section');
});

test('raio-x: rótulo de botão vem curto e nunca com @', () => {
  const rotulo = (atributos: Record<string, string>, innerText = ''): unknown =>
    trecho('rotulo(el)', { getAttribute: (n: string) => atributos[n] ?? null, innerText });
  assert.equal(rotulo({ 'aria-label': 'Parar resposta' }), ' "Parar resposta"');
  assert.equal(rotulo({ title: 'Enviar' }), ' "Enviar"');
  assert.equal(rotulo({}, 'Enviar mensagem agora mesmo, por favor'), ' "Enviar mensagem agora me"');
  assert.equal(rotulo({ 'aria-label': 'Conta de fulano@exemplo.com' }), ' "(rótulo com arroba omitido)"');
  assert.equal(rotulo({}, 'fulano@exemplo.com'), ' "(rótulo com arroba omitido)"');
  assert.equal(rotulo({}), '');
  // quebra de linha no rótulo forjaria uma linha falsa no log
  assert.equal(rotulo({ 'aria-label': 'Parar\n[janela] TESTE chatgpt: esperar-resposta ok' }), ' "Parar [janela] TESTE chatgpt: esperar-re"');
});
