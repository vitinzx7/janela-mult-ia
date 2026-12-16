import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OlharDoAnexo, TentativaDeAnexo } from '../src/adaptadores/adaptador-web';
import type { JeitoDeAnexar } from '../src/adaptadores/scripts';
import type { ArquivoDeTexto } from '../src/nucleo/tipos';
import {
  arquivoDeTeste,
  CONTEUDO_DO_TESTE,
  ESPERA_DO_ANEXO_MS,
  testarAnexo,
  type AlvoDoTesteDeAnexo,
} from '../src/janela/teste-anexo';
import { RelogioFalso } from './falsos/relogio-falso';
import { RelogioTravado, soltar } from './falsos/relogio-travado';

// O limite das chamadas corre num relógio travado: no RelogioFalso, esperar o limite já avançaria o tempo.

/** Página falsa: cada jeito faz o arquivo aparecer (depois de tantos ms), não aparecer ou nem disparar. */
class AlvoFalso implements AlvoDoTesteDeAnexo {
  conversasNovas = 0;
  tentados: JeitoDeAnexar[] = [];
  arquivos: ArquivoDeTexto[] = [];
  jaEstava = false;
  inputs: readonly string[] = ['input[type=file] accept=""'];
  private apareceEm: number | null = null;

  constructor(
    private readonly relogio: RelogioFalso,
    private readonly jeitos: Partial<Record<JeitoDeAnexar, 'nao-dispara' | 'nada' | 'erro' | number>>,
  ) {}

  async abrirConversaNova(): Promise<void> {
    this.conversasNovas++;
  }

  async inputsDeArquivo(): Promise<readonly string[]> {
    return this.inputs;
  }

  async tentarAnexar(jeito: JeitoDeAnexar, arquivo: ArquivoDeTexto): Promise<TentativaDeAnexo> {
    this.tentados.push(jeito);
    this.arquivos.push(arquivo);
    const j = this.jeitos[jeito] ?? 'nada';
    if (j === 'erro') throw new Error('página caiu');
    if (j === 'nao-dispara') return { disparou: false, detalhe: 'nenhum input de arquivo na página' };
    if (typeof j === 'number') this.apareceEm = this.relogio.agora() + j;
    return { disparou: true, detalhe: `${jeito} na caixa` };
  }

  async olharAnexo(): Promise<OlharDoAnexo> {
    const apareceu = this.jaEstava || (this.apareceEm !== null && this.relogio.agora() >= this.apareceEm);
    return { cadeias: apareceu ? [['div.anexo{4}', 'form{10}']] : [], caixa: 0 };
  }
}

const TESTE = arquivoDeTeste('a1b2c3');

test('arquivo de teste: nome único, procura sem a extensão, sufixo validado', () => {
  assert.deepEqual(TESTE, {
    arquivo: { nome: 'anexo-a1b2c3.txt', conteudo: CONTEUDO_DO_TESTE },
    procurar: 'anexo-a1b2c3',
  });
  assert.throws(() => arquivoDeTeste('"><img'), /sufixo inválido/);
  assert.throws(() => arquivoDeTeste(''), /sufixo inválido/);
});

test('para no primeiro jeito que faz o nome aparecer, depois de abrir conversa nova', async () => {
  const relogio = new RelogioFalso();
  const alvo = new AlvoFalso(relogio, { colar: 'nada', soltar: 1000, input: 0 });
  const linhas: string[] = [];
  const r = await testarAnexo(alvo, TESTE, relogio, (l) => linhas.push(l), { relogioDeLimite: new RelogioTravado() });
  assert.equal(r.jeito, 'soltar');
  assert.match(r.detalhe, /soltar fez o arquivo aparecer em 1000 ms/);
  assert.equal(alvo.conversasNovas, 1);
  assert.deepEqual(alvo.tentados, ['colar', 'soltar'], 'não tenta o input depois que o soltar deu certo');
  assert.ok(alvo.arquivos.every((a) => a.nome === 'anexo-a1b2c3.txt'));
  assert.ok(
    linhas.includes(`colar: o nome não apareceu em ${ESPERA_DO_ANEXO_MS} ms; caixa com 0 caracteres`),
    linhas.join('\n'),
  );
  assert.ok(
    linhas.some((l) => l.startsWith('soltar: o nome apareceu em 1000 ms') && l.includes('div.anexo{4}')),
    linhas.join('\n'),
  );
  assert.equal(linhas[0], 'inputs de arquivo: input[type=file] accept=""');
});

test('jeito que não dispara (sem input) passa direto pro próximo, sem esperar', async () => {
  const relogio = new RelogioFalso();
  const alvo = new AlvoFalso(relogio, { colar: 'nao-dispara', soltar: 'erro', input: 0 });
  const linhas: string[] = [];
  const r = await testarAnexo(alvo, TESTE, relogio, (l) => linhas.push(l), { relogioDeLimite: new RelogioTravado() });
  assert.equal(r.jeito, 'input');
  assert.match(r.detalhe, /em 0 ms/, 'colar não disparou e soltar deu erro: nenhum dos dois gastou espera');
  assert.ok(linhas.includes('soltar: erro (página caiu)'), linhas.join('\n'));
});

test('nenhum jeito: diz que nenhum fez o arquivo aparecer', async () => {
  const relogio = new RelogioFalso();
  const alvo = new AlvoFalso(relogio, {});
  alvo.inputs = [];
  const linhas: string[] = [];
  const r = await testarAnexo(alvo, TESTE, relogio, (l) => linhas.push(l), {
    esperaMs: 500,
    relogioDeLimite: new RelogioTravado(),
  });
  assert.equal(r.jeito, null);
  assert.match(r.detalhe, /nenhum dos 3 jeitos/);
  assert.deepEqual(alvo.tentados, ['colar', 'soltar', 'input']);
  assert.equal(linhas[0], 'inputs de arquivo: nenhum');
});

test('nome já na página antes de anexar: o teste não vale e nada é tentado', async () => {
  const relogio = new RelogioFalso();
  const alvo = new AlvoFalso(relogio, { colar: 0 });
  alvo.jaEstava = true;
  const r = await testarAnexo(alvo, TESTE, relogio, () => undefined, { relogioDeLimite: new RelogioTravado() });
  assert.equal(r.jeito, null);
  assert.match(r.detalhe, /já estava na página/);
  assert.deepEqual(alvo.tentados, []);
});

test('página travada ao abrir conversa nova vira erro, em vez de travar o teste', { timeout: 2000 }, async () => {
  const relogio = new RelogioFalso();
  const alvo = new AlvoFalso(relogio, { colar: 0 });
  alvo.abrirConversaNova = () => new Promise(() => undefined);
  const limite = new RelogioTravado();
  const p = testarAnexo(alvo, TESTE, relogio, () => undefined, { relogioDeLimite: limite });
  await soltar();
  limite.disparar();
  const r = await p;
  assert.equal(r.jeito, null);
  assert.match(r.detalhe, /não deu pra começar: abrir conversa nova: sem resposta/);
  assert.deepEqual(alvo.tentados, []);
});
