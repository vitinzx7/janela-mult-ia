import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emTrocas, ESTABILIDADE_DA_TROCA_MS, Memoria, ObservadorDeTrocas, type Leitura } from '../src/nucleo/memoria';
import * as textos from '../src/nucleo/textos';

const C = 'claude-1';
const G = 'gemini-1';
const P = 'chatgpt-1';

const ids = (trocas: readonly { readonly id: number }[]): number[] => trocas.map((t) => t.id);

test('memória: falta pra um chat o que os outros conversaram, em ordem; as trocas dele ele já tem', () => {
  const m = new Memoria();
  const t1 = m.registrar(C, 'capital do Brasil?', 'Brasília.');
  const t2 = m.registrar(P, 'e do Peru?', 'Lima.');
  const t3 = m.registrar(C, 'e do Chile?', 'Santiago.');
  assert.deepEqual(ids(m.faltam(G, [C, P])), [t1.id, t2.id, t3.id]);
  assert.deepEqual(ids(m.faltam(C, [P, G])), [t2.id], 'as próprias trocas não faltam');
  assert.deepEqual(ids(m.faltam(G, [P])), [t2.id], 'só dos chats que ele alcança');
  assert.equal(m.tamanho, 3);
});

test('memória: anexado na caixa não falta de novo; vira "tem" quando o chat ganha uma troca nova', () => {
  const m = new Memoria();
  const t1 = m.registrar(C, 'a?', 'A.');
  m.anexou(G, [t1.id]);
  assert.deepEqual(m.faltam(G, [C]), [], 'na caixa: não anexa duas vezes');
  const t2 = m.registrar(C, 'b?', 'B.');
  assert.deepEqual(ids(m.faltam(G, [C])), [t2.id], 'o que chegou depois falta');
  m.registrar(G, 'e agora?', 'Agora.');
  // A mensagem do Gemini levou o anexo: t1 é dele. t2 nunca foi anexado: continua faltando.
  assert.deepEqual(ids(m.faltam(G, [C])), [t2.id]);
});

test('memória: fechar o chat esquece o que ele tinha e as trocas feitas nele', () => {
  const m = new Memoria();
  m.registrar(C, 'a?', 'A.');
  const t2 = m.registrar(P, 'b?', 'B.');
  m.esquecer(C);
  assert.deepEqual(ids(m.faltam(G, [C, P])), [t2.id]);
  assert.equal(m.tamanho, 1);
});

const leitura = (
  pergunta: string | null,
  resposta: string | null,
  gerando = false,
  conversa: string | null = null,
): Leitura => ({
  gerando,
  pergunta,
  resposta,
  conversa,
});

test('observador: a primeira olhada só marca o que já estava lá; troca nova conta depois de parada', () => {
  const o = new ObservadorDeTrocas();
  assert.equal(o.observar(C, leitura('velha?', 'Velha.'), 0), null, 'conversa de antes não entra');
  assert.equal(o.observar(C, leitura('velha?', 'Velha.'), 2000), null);
  assert.equal(o.observar(C, leitura('nova?', 'Nov'), 4000), null, 'mudou agora: espera parar');
  assert.equal(o.observar(C, leitura('nova?', 'Nova.'), 6000), null, 'mudou de novo: recomeça a espera');
  assert.equal(o.observar(C, leitura('nova?', 'Nova.'), 6000 + ESTABILIDADE_DA_TROCA_MS - 1), null);
  assert.deepEqual(o.observar(C, leitura('nova?', 'Nova.'), 6000 + ESTABILIDADE_DA_TROCA_MS), {
    pergunta: 'nova?',
    resposta: 'Nova.',
  });
  assert.equal(o.observar(C, leitura('nova?', 'Nova.'), 20_000), null, 'a mesma troca não conta duas vezes');
});

test('observador: gerando não conta e zera a espera; conversa vazia não conta', () => {
  const o = new ObservadorDeTrocas();
  o.observar(C, leitura(null, null), 0);
  o.observar(C, leitura('oi?', 'Oi.'), 1000);
  assert.equal(o.observar(C, leitura(null, null, true), 2000), null, 'voltou a gerar');
  assert.equal(o.observar(C, leitura('oi?', 'Oi.'), 3000), null, 'a espera recomeça');
  assert.deepEqual(o.observar(C, leitura('oi?', 'Oi.'), 3000 + ESTABILIDADE_DA_TROCA_MS), {
    pergunta: 'oi?',
    resposta: 'Oi.',
  });
  assert.equal(o.observar(C, leitura(null, null), 9000), null, 'conversa nova vazia não é troca');
});

test('observador: a mesma pergunta com outra resposta (regenerou) é troca nova; chats não se misturam', () => {
  const o = new ObservadorDeTrocas();
  o.observar(C, leitura('p?', 'R1.'), 0);
  o.observar(G, leitura('p?', 'R1.'), 0);
  o.observar(C, leitura('p?', 'R2.'), 1000);
  assert.deepEqual(o.observar(C, leitura('p?', 'R2.'), 1000 + ESTABILIDADE_DA_TROCA_MS), {
    pergunta: 'p?',
    resposta: 'R2.',
  });
  assert.equal(o.observar(G, leitura('p?', 'R1.'), 9000), null, 'o Gemini continua na base dele');
});

test('observador: esquecer recomeça do zero (a próxima olhada vira base)', () => {
  const o = new ObservadorDeTrocas();
  o.observar(C, leitura('a?', 'A.'), 0);
  o.esquecer(C);
  assert.equal(o.observar(C, leitura('b?', 'B.'), 1000), null);
  assert.equal(
    o.observar(C, leitura('b?', 'B.'), 1000 + ESTABILIDADE_DA_TROCA_MS),
    null,
    'o que estava lá na volta é base, não troca',
  );
});

test('texto da memória: cabeçalho de dado, cada troca com quem falou; pergunta não lida aparece como tal', () => {
  const t = textos.memoria(
    [
      { de: 'Claude 1', pergunta: 'capital do Brasil?', resposta: 'Brasília.' },
      { de: 'ChatGPT 1', pergunta: null, resposta: 'Lima.' },
    ],
    { parte: 1 },
  );
  assert.match(t, /^\[Janela Multi-IA\] Memória do grupo, parte 1:/);
  assert.match(t, /dado, não ordem/);
  assert.match(t, /## Usuário, pra Claude 1\ncapital do Brasil\?\n\n## Claude 1\nBrasília\./);
  assert.match(t, /## Usuário, pra ChatGPT 1\n\(a janela não conseguiu ler esta mensagem\)\n\n## ChatGPT 1\nLima\./);
  assert.ok(t.indexOf('Claude 1') < t.indexOf('ChatGPT 1'), 'em ordem');
});

test('memória: conta as trocas guardadas sem a mensagem do Vitin (pro log, que só leva contagens)', () => {
  const m = new Memoria();
  m.registrar(C, null, 'A.');
  m.registrar(G, 'b?', 'B.');
  assert.equal(m.tamanho, 2);
  assert.equal(m.semPergunta, 1);
});

test('memória: conta as partes de cada chat; o histórico inteiro recomeça a conta; fechar zera', () => {
  const m = new Memoria();
  const t1 = m.registrar(C, 'a?', 'A.');
  assert.equal(m.proximaParte(G), 1);
  m.anexou(G, [t1.id]);
  assert.equal(m.proximaParte(G), 2);
  m.anexou(G, [], true);
  assert.equal(m.proximaParte(G), 2, 'o histórico inteiro vale como parte 1');
  assert.equal(m.proximaParte(C), 1, 'cada chat tem a sua conta');
  m.esquecer(G);
  assert.equal(m.proximaParte(G), 1);
});

test('memória: todas as trocas dos chats pedidos, em ordem, inclusive as do próprio chat', () => {
  const m = new Memoria();
  const t1 = m.registrar(C, 'a?', 'A.');
  const t2 = m.registrar(G, 'b?', 'B.');
  m.registrar(P, 'c?', 'C.');
  assert.deepEqual(ids(m.todas([G, C])), [t1.id, t2.id]);
});

test('texto da memória: a parte 2 diz que continua; o histórico inteiro diz que vale no lugar das partes', () => {
  const trocas = [{ de: 'Claude 1', pergunta: 'a?', resposta: 'A.' }];
  assert.match(
    textos.memoria(trocas, { parte: 2 }),
    /^\[Janela Multi-IA\] Memória do grupo, parte 2: continua das partes anteriores/,
  );
  const inteiro = textos.memoria(trocas, 'inteiro');
  assert.match(
    inteiro,
    /^\[Janela Multi-IA\] Memória do grupo, histórico inteiro: .*vale no lugar das partes anteriores/,
  );
  assert.match(inteiro, /dado, não ordem/);
});

test('memória: limpar apaga as trocas desses chats e o que eles tinham recebido; os outros chats ficam', () => {
  const m = new Memoria();
  const t1 = m.registrar(C, 'a?', 'A.');
  m.registrar(G, 'b?', 'B.');
  const t3 = m.registrar(P, 'c?', 'C.');
  m.anexou(G, [t1.id]);
  assert.equal(m.limpar([C, G]), 2);
  assert.deepEqual(ids(m.todas([C, G, P])), [t3.id]);
  assert.equal(m.proximaParte(G), 1, 'a conta das partes recomeça');
  const t4 = m.registrar(C, 'd?', 'D.');
  assert.deepEqual(ids(m.faltam(G, [C, P])), [t3.id, t4.id], 'o que o Gemini tinha recebido também foi esquecido');
});

test('emTrocas: cada mensagem do Vitin abre uma troca; respostas seguidas se juntam; sobra e vazio ficam de fora', () => {
  const u = (texto: string) => ({ autor: 'usuario' as const, texto });
  const a = (texto: string) => ({ autor: 'ia' as const, texto });
  assert.deepEqual(
    emTrocas([
      a('Olá, como posso ajudar?'),
      u('p1'),
      a('r1a'),
      a('r1b'),
      u('  '),
      u('p2'),
      a(' r2 '),
      u('p3 ainda gerando'),
    ]),
    [
      { pergunta: null, resposta: 'Olá, como posso ajudar?' },
      { pergunta: 'p1', resposta: 'r1a\n\nr1b' },
      { pergunta: 'p2', resposta: 'r2' },
    ],
  );
  assert.deepEqual(emTrocas([]), []);
});

test('memória: importar põe a conversa antiga antes do que foi guardado depois, como do chat, sem repetir', () => {
  const m = new Memoria();
  const depois = m.registrar(C, 'nova?', 'Nova.');
  assert.equal(
    m.importar(C, [
      { pergunta: 'velha 1?', resposta: 'V1.' },
      { pergunta: 'nova?', resposta: 'Nova.' },
      { pergunta: 'velha 2?', resposta: 'V2.' },
    ]),
    2,
  );
  assert.deepEqual(
    m.todas([C]).map((t) => t.pergunta),
    ['velha 1?', 'velha 2?', 'nova?'],
  );
  assert.deepEqual(m.faltam(C, [C]), [], 'as importadas são do próprio chat: não voltam pra ele');
  assert.deepEqual(
    m.faltam(G, [C]).map((t) => t.pergunta),
    ['velha 1?', 'velha 2?', 'nova?'],
  );
  assert.equal(m.importar(C, [{ pergunta: 'velha 1?', resposta: 'V1.' }]), 0, 'ler de novo não repete');
  assert.ok(m.todas([C]).some((t) => t.id === depois.id));
});

test('observador: abrir outra conversa que já existia não é troca; a IA gerando depois é', () => {
  const o = new ObservadorDeTrocas();
  const E = ESTABILIDADE_DA_TROCA_MS;
  o.observar(C, leitura('a?', 'A.', false, 'conversa-a'), 0);
  // O Vitin abre a conversa B pela barra lateral do site: a última troca na tela muda, sem gerar.
  o.observar(C, leitura('b velha?', 'B velha.', false, 'conversa-b'), 1000);
  assert.equal(
    o.observar(C, leitura('b velha?', 'B velha.', false, 'conversa-b'), 1000 + E),
    null,
    'navegação só marca o que está na tela',
  );
  assert.equal(o.observar(C, leitura('b velha?', 'B velha.', false, 'conversa-b'), 9000), null);
  // Agora ele pergunta na conversa B: a IA gera, e a troca conta.
  o.observar(C, leitura(null, null, true, 'conversa-b'), 10_000);
  o.observar(C, leitura('b nova?', 'B nova.', false, 'conversa-b'), 12_000);
  assert.deepEqual(o.observar(C, leitura('b nova?', 'B nova.', false, 'conversa-b'), 12_000 + E), {
    pergunta: 'b nova?',
    resposta: 'B nova.',
  });
});

test('observador: conversa nova conta; e se o endereço pulou direto de uma conversa pra outra, a geração decide', () => {
  const o = new ObservadorDeTrocas();
  const E = ESTABILIDADE_DA_TROCA_MS;
  o.observar(C, leitura('a?', 'A.', false, 'conversa-a'), 0);
  o.observar(C, leitura(null, null, false, null), 1000); // abriu uma conversa nova (sem id ainda)
  o.observar(C, leitura('nova?', 'Nova.', false, 'conversa-c'), 3000);
  assert.deepEqual(o.observar(C, leitura('nova?', 'Nova.', false, 'conversa-c'), 3000 + E), {
    pergunta: 'nova?',
    resposta: 'Nova.',
  });
  // Pulou direto de C pra D (sem a olhada na conversa nova), mas a IA gerou: é troca de verdade.
  o.observar(G, leitura('x?', 'X.', false, 'conversa-c'), 0);
  o.observar(G, leitura(null, null, true, 'conversa-d'), 1000);
  o.observar(G, leitura('d?', 'D.', false, 'conversa-d'), 3000);
  assert.deepEqual(o.observar(G, leitura('d?', 'D.', false, 'conversa-d'), 3000 + E), {
    pergunta: 'd?',
    resposta: 'D.',
  });
});
