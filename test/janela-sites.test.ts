import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirAbertura, enderecoDaConversa, SITES } from '../src/janela/sites';
import { SITES_WEB } from '../src/adaptadores/seletores';

test('domínio de login conhecido abre popup (inclusive subdomínio)', () => {
  assert.equal(decidirAbertura('https://accounts.google.com/o/oauth2/auth?x=1').acao, 'popup');
  assert.equal(decidirAbertura('https://auth.openai.com/authorize').acao, 'popup');
  assert.equal(decidirAbertura('https://www.claude.ai/login').acao, 'popup');
});

test('https de fora vai pro navegador do sistema', () => {
  assert.equal(decidirAbertura('https://exemplo.com/artigo').acao, 'externo');
});

test('domínio parecido com o de login NÃO conta como conhecido', () => {
  assert.equal(decidirAbertura('https://claude.ai.evil.com/').acao, 'externo');
  assert.equal(decidirAbertura('https://evilclaude.ai/').acao, 'externo');
  assert.equal(decidirAbertura('https://accounts.google.com.evil.com/').acao, 'externo');
});

test('o que não é https é negado, mesmo em domínio conhecido', () => {
  assert.equal(decidirAbertura('http://claude.ai/').acao, 'negar');
  assert.equal(decidirAbertura('file:///etc/passwd').acao, 'negar');
  assert.equal(decidirAbertura('javascript:alert(1)').acao, 'negar');
  assert.equal(decidirAbertura('isto não é url').acao, 'negar');
});

test('os três sites são https e cada IA aparece uma vez', () => {
  assert.deepEqual(
    SITES.map((s) => s.ia),
    ['claude', 'chatgpt', 'gemini'],
  );
  for (const s of SITES) assert.ok(s.url.startsWith('https://'));
});

test('endereço da conversa de uma tarefa: o caminho que o adaptador lê de volta, e id estranho não passa', () => {
  assert.equal(enderecoDaConversa('claude', 'abc-123'), 'https://claude.ai/chat/abc-123');
  assert.equal(enderecoDaConversa('chatgpt', '6761f0e2-aa'), 'https://chatgpt.com/c/6761f0e2-aa');
  assert.equal(enderecoDaConversa('gemini', 'f3a9c1'), 'https://gemini.google.com/app/f3a9c1');
  for (const ia of ['claude', 'chatgpt', 'gemini'] as const) {
    const url = new URL(enderecoDaConversa(ia, 'id_9-x') ?? '');
    assert.equal(new RegExp(SITES_WEB[ia].conversaNoEndereco).exec(url.pathname)?.[1], 'id_9-x', ia);
  }
  for (const ruim of ['', '../x', 'a/b', 'a?b=1', 'a b', 'x'.repeat(129)])
    assert.equal(enderecoDaConversa('claude', ruim), null, ruim);
});
