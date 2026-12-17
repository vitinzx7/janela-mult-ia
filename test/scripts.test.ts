import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  DESCREVER_ELEMENTO,
  scriptAcharCaixa,
  scriptContarElementos,
  scriptEstaGerando,
  scriptFocarCaixa,
  scriptLerUltimaMensagem,
  scriptOpcoesDeForca,
} from '../src/adaptadores/scripts';

interface ElFalso {
  innerText?: string;
  visivel?: boolean;
  focado?: boolean;
  focus?: () => void;
  /** O que querySelectorAll acha DENTRO do elemento, por seletor. */
  dentro?: Record<string, ElFalso[]>;
  /** Elementos que este contém (pro contains). */
  contem?: ElFalso[];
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
        Object.assign(el, { querySelectorAll: (sel: string) => e.dentro?.[sel] ?? [] });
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

/** Bloco de conteúdo falso: o texto e quem ele contém. */
const bloco = (innerText: string, contem: ElFalso[] = []): ElFalso & { contains: (o: unknown) => boolean } => ({
  innerText,
  contem,
  contains: (o) => contem.includes(o as ElFalso),
});

test('ler: sem conteúdo definido, devolve a ÚLTIMA mensagem inteira, com trim', () => {
  const tabela = { '.r': [{ innerText: 'primeira' }, { innerText: 'segunda' }, { innerText: '  terceira \n' }] };
  assert.equal(rodar(scriptLerUltimaMensagem([{ mensagem: '.r' }]), tabela), 'terceira');
});

test('ler: null sem resposta ou com a última vazia', () => {
  assert.equal(rodar(scriptLerUltimaMensagem([{ mensagem: '.r' }]), {}), null);
  assert.equal(
    rodar(scriptLerUltimaMensagem([{ mensagem: '.r' }]), { '.r': [{ innerText: 'a' }, { innerText: '  ' }] }),
    null,
  );
});

test('ler: vale o primeiro candidato que acha alguma mensagem', () => {
  const tabela = { '.b': [{ innerText: 'do b' }] };
  assert.equal(rodar(scriptLerUltimaMensagem([{ mensagem: '.a' }, { mensagem: '.b' }]), tabela), 'do b');
});

test('ler: da última mensagem, só os blocos de conteúdo, juntos (sem rótulo, raciocínio nem botões)', () => {
  const leitura = [{ mensagem: '.m', conteudo: '.c' }];
  const tabela = {
    '.m': [
      { innerText: 'velha', dentro: { '.c': [bloco('velha')] } },
      {
        innerText: 'Claude respondeu: OK\nPensando\n parte 1 \nparte 2\nCopiar',
        dentro: { '.c': [bloco(' parte 1 '), bloco(''), bloco('parte 2')] },
      },
    ],
  };
  assert.equal(rodar(scriptLerUltimaMensagem(leitura), tabela), 'parte 1\n\nparte 2');
});

test('ler: mensagem que ainda não tem bloco de conteúdo (só raciocinando) é null, sem cair no próximo candidato', () => {
  const leituras = [{ mensagem: '.m', conteudo: '.c' }, { mensagem: '.outra' }];
  const tabela = { '.m': [{ innerText: 'Pensando...', dentro: {} }], '.outra': [{ innerText: 'não é daqui' }] };
  assert.equal(rodar(scriptLerUltimaMensagem(leituras), tabela), null);
});

test('ler: juntar diz como os blocos se juntam (a pergunta no Gemini é um bloco por linha)', () => {
  const tabela = { '.m': [{ dentro: { '.c': [bloco('linha 1'), bloco('linha 2')] } }] };
  assert.equal(
    rodar(scriptLerUltimaMensagem([{ mensagem: '.m', conteudo: '.c', juntar: '\n' }]), tabela),
    'linha 1\nlinha 2',
  );
});

test('ler: bloco dentro de outro bloco conta uma vez', () => {
  const dentro = bloco('b');
  const fora = bloco('a b', [dentro]);
  const tabela = { '.m': [{ dentro: { '.c': [fora, dentro] } }] };
  assert.equal(rodar(scriptLerUltimaMensagem([{ mensagem: '.m', conteudo: '.c' }]), tabela), 'a b');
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

test('nível de raciocínio: lê só opções visíveis, estado marcado e botão do submenu', () => {
  const seletor =
    '[role="menuitemradio"], [role="option"], [role="radio"], [role="menuitem"], button, [role="button"], [role="combobox"]';
  const elemento = (texto: string, checado: boolean) => ({
    innerText: texto,
    getAttribute: (nome: string) => (nome === 'aria-checked' && checado ? 'true' : null),
    getBoundingClientRect: () => ({ left: 1, top: 2, width: 4, height: 6 }),
  });
  const r = JSON.parse(
    JSON.stringify(
      rodar(scriptOpcoesDeForca(), {
        [seletor]: [
          elemento('Médio', true),
          elemento('Thinking level: High', false),
          elemento('texto da conversa', false),
        ],
      }),
    ),
  ) as { niveis: { rotulo: string; marcada: boolean }[]; acionadores: { rotulo: string }[] };
  assert.deepEqual(r.niveis, [
    { rotulo: 'Médio', marcada: true, centro: { x: 3, y: 5 } },
    { rotulo: 'Thinking level: High', marcada: false, centro: { x: 3, y: 5 } },
  ]);
  assert.deepEqual(r.acionadores, [{ rotulo: 'Thinking level: High', marcada: false, centro: { x: 3, y: 5 } }]);
});

test('contar: quantos elementos cada candidato acha', () => {
  // JSON: o objeto vem de outro contexto do vm, com protótipo diferente.
  const r = rodar(scriptContarElementos(['.a', '.b']), { '.a': [{}, {}] });
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { '.a': 2, '.b': 0 });
});

// ---------- raio-x: a trava de privacidade ----------

const trecho = (expressao: string, el: unknown): unknown =>
  runInNewContext(`${DESCREVER_ELEMENTO}\n${expressao}`, { el });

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

test('raio-x: rótulo de botão diz de onde veio, vem curto e nunca com @', () => {
  const rotulo = (atributos: Record<string, string>, innerText = ''): unknown =>
    trecho('rotulo(el)', { getAttribute: (n: string) => atributos[n] ?? null, innerText });
  assert.equal(rotulo({ 'aria-label': 'Parar resposta' }), ' aria-label="Parar resposta"');
  assert.equal(rotulo({ title: 'Enviar' }), ' title="Enviar"');
  assert.equal(rotulo({ 'aria-label': 'Stop', title: 'Stop' }, 'x'), ' aria-label="Stop" title="Stop"');
  assert.equal(
    rotulo({ 'aria-label': '  ' }, 'Enviar mensagem agora mesmo, por favor'),
    ' texto="Enviar mensagem agora me"',
  );
  assert.equal(
    rotulo({ 'aria-label': 'Conta de fulano@exemplo.com', title: 'ok' }),
    ' aria-label="(omitido: tinha arroba)" title="ok"',
  );
  assert.equal(rotulo({}, 'fulano@exemplo.com'), ' texto="(omitido: tinha arroba)"');
  assert.equal(rotulo({}), '');
  // quebra de linha no rótulo forjaria uma linha falsa no log
  assert.equal(
    rotulo({ 'aria-label': 'Parar\n[janela] TESTE chatgpt: esperar-resposta ok' }),
    ' aria-label="Parar [janela] TESTE chatgpt: esperar-re"',
  );
});
