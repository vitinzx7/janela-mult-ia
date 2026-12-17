import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdaptadorWeb, ESPERA_CAIXA_MS, PAUSA_TECLA_MS } from '../src/adaptadores/adaptador-web';
import { criarAdaptador } from '../src/adaptadores/index';
import { SITES_WEB, seletoresDeResposta } from '../src/adaptadores/seletores';
import { IAS } from '../src/nucleo/tipos';
import { RelogioFalso } from './falsos/relogio-falso';
import { PaginaFalsa } from './falsos/pagina-falsa';

function montar(ia: 'claude' | 'chatgpt' | 'gemini' = 'claude') {
  const pagina = new PaginaFalsa();
  const relogio = new RelogioFalso();
  pagina.urlAtual = SITES_WEB[ia].urlConversaNova;
  return { pagina, relogio, ad: new AdaptadorWeb(ia, pagina, relogio) };
}

test('escrever digita linha por linha, com Shift+Enter entre elas e sem Enter puro', async () => {
  const { pagina, ad } = montar();
  await ad.escrever('um\ndois\n\ntres');
  const digitado = pagina.chamadas.filter((c) => c.startsWith('inserir:') || c.startsWith('tecla:'));
  assert.deepEqual(digitado, [
    'inserir:um',
    'tecla:Enter+shift',
    'inserir:dois',
    'tecla:Enter+shift',
    'tecla:Enter+shift',
    'inserir:tres',
  ]);
});

test('escrever dá uma pausa depois de cada Shift+Enter, pro texto seguinte não passar na frente', async () => {
  const { relogio, ad } = montar();
  await ad.escrever('a\nb\nc');
  assert.equal(relogio.agora(), 2 * PAUSA_TECLA_MS);
});

test('escrever aceita fim de linha do Windows', async () => {
  const { pagina, ad } = montar();
  await ad.escrever('a\r\nb');
  assert.deepEqual(
    pagina.chamadas.filter((c) => c.startsWith('inserir:') || c.startsWith('tecla:')),
    ['inserir:a', 'tecla:Enter+shift', 'inserir:b'],
  );
});

test('escrever limpa a caixa ANTES de digitar', async () => {
  const { pagina, ad } = montar();
  await ad.escrever('oi');
  assert.ok(pagina.chamadas.indexOf('executar:limpar') >= 0);
  assert.ok(pagina.chamadas.indexOf('executar:limpar') < pagina.chamadas.indexOf('inserir:oi'));
});

test('escrever falha (e não digita) se a caixa não limpou', async () => {
  const { pagina, ad } = montar();
  pagina.responder = (t) => (t === 'limpar' ? false : '#caixa');
  await assert.rejects(ad.escrever('oi'), /caixa \(claude\)/);
  assert.equal(
    pagina.chamadas.some((c) => c.startsWith('inserir:')),
    false,
  );
});

test('enviar foca a caixa e aperta Enter puro', async () => {
  const { pagina, ad } = montar();
  await ad.enviar();
  assert.deepEqual(pagina.chamadas, ['executar:focar', 'tecla:Enter']);
});

test('sem caixa: erro com o nome do elemento e do site, e a saúde mostra "caixa"', async () => {
  const { pagina, ad } = montar('gemini');
  pagina.responder = () => null;
  await assert.rejects(ad.escrever('oi'), /caixa \(gemini\)/);
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['caixa'] });
});

test('falha de lerUltimaResposta aparece como "resposta" e some quando a mesma operação dá certo', async () => {
  const { pagina, ad } = montar();
  pagina.responder = (t) => (t === 'ler' ? 42 : t === 'gerando' ? false : '#caixa');
  await assert.rejects(ad.lerUltimaResposta(), /resposta \(claude\)/);
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['resposta'] });

  // outra operação dar certo não limpa
  await ad.estaGerando();
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['resposta'] });

  pagina.responder = (t) => (t === 'ler' ? 'olá' : '#caixa');
  assert.equal(await ad.lerUltimaResposta(), 'olá');
  assert.deepEqual(await ad.checarSaude(), { ok: true });
});

test('falha de estaGerando aparece como "parar"', async () => {
  const { pagina, ad } = montar();
  pagina.responder = (t) => (t === 'gerando' ? 'sim' : '#caixa');
  await assert.rejects(ad.estaGerando(), /parar \(claude\)/);
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['parar'] });
});

test('lerUltimaResposta devolve null quando a página não tem resposta', async () => {
  const { ad } = montar();
  assert.equal(await ad.lerUltimaResposta(), null);
});

test('saúde ok quando a caixa existe e nada falhou', async () => {
  const { ad } = montar();
  assert.deepEqual(await ad.checarSaude(), { ok: true });
});

test('abrirConversaNova navega e espera a caixa aparecer', async () => {
  const { pagina, relogio, ad } = montar('chatgpt');
  let tentativas = 0;
  pagina.responder = (t) => {
    if (t !== 'achar') return null;
    tentativas++;
    return tentativas >= 4 ? '#prompt-textarea' : null;
  };
  await ad.abrirConversaNova();
  assert.equal(pagina.chamadas[0], 'navegar:https://chatgpt.com/');
  assert.equal(tentativas, 4);
  assert.ok(relogio.agora() > 0 && relogio.agora() < ESPERA_CAIXA_MS);
});

test('abrirConversaNova desiste no limite, com erro de "caixa"', async () => {
  const { pagina, relogio, ad } = montar();
  pagina.responder = () => null;
  await assert.rejects(ad.abrirConversaNova(), /caixa \(claude\)/);
  assert.ok(relogio.agora() >= ESPERA_CAIXA_MS);
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['caixa'] });
});

test('abrirConversaNova que dá certo depois limpa a falha', async () => {
  const { pagina, ad } = montar();
  pagina.responder = () => null;
  await assert.rejects(ad.abrirConversaNova());
  pagina.responder = () => '#caixa';
  await ad.abrirConversaNova();
  assert.deepEqual(await ad.checarSaude(), { ok: true });
});

test('host de fora do site = "login"', async () => {
  const { pagina, ad } = montar('gemini');
  pagina.urlAtual = 'https://accounts.google.com/v3/signin';
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['login'] });
});

test('tela de login no mesmo host também é "login"', async () => {
  const { pagina, ad } = montar('claude');
  pagina.urlAtual = 'https://claude.ai/login?returnTo=%2Fnew';
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['login'] });
});

test('host parecido mas de outro dono não passa por o do site', async () => {
  const { pagina, ad } = montar('claude');
  pagina.urlAtual = 'https://claude.ai.evil.com/new';
  assert.deepEqual(await ad.checarSaude(), { ok: false, faltando: ['login'] });
});

test('criarAdaptador devolve o adaptador do site pedido', () => {
  for (const ia of IAS) assert.equal(criarAdaptador(ia, new PaginaFalsa()).ia, ia);
});

test('raioX leva pra página os candidatos do site e o texto procurado, e devolve o que ela mediu', async () => {
  const { pagina, ad } = montar('chatgpt');
  const medido = { contagens: {} };
  pagina.responder = (t) => (t === 'raio-x' ? medido : '#caixa');
  assert.equal(await ad.raioX('OK'), medido);
  const script = pagina.scripts.at(-1) ?? '';
  const site = SITES_WEB.chatgpt;
  for (const s of [...site.caixa, ...site.parar, ...seletoresDeResposta(site.resposta), 'OK']) {
    assert.ok(script.includes(JSON.stringify(s)), `faltou ${s} no script`);
  }
});

test('botoesPertoDaCaixa: lista de textos, ou null quando a página não achou a caixa', async () => {
  const { pagina, ad } = montar();
  pagina.responder = (t) => (t === 'botoes' ? ['button[data-testid=stop-button]{0}'] : '#caixa');
  assert.deepEqual(await ad.botoesPertoDaCaixa(), ['button[data-testid=stop-button]{0}']);
  pagina.responder = (t) => (t === 'botoes' ? null : '#caixa');
  assert.equal(await ad.botoesPertoDaCaixa(), null);
});

test('medição que falha não acende o semáforo', async () => {
  const { pagina, ad } = montar();
  pagina.responder = (t) => {
    if (t === 'raio-x' || t === 'botoes') throw new Error('página fechou');
    return '#caixa';
  };
  await assert.rejects(ad.raioX('OK'), /página fechou/);
  await assert.rejects(ad.botoesPertoDaCaixa(), /página fechou/);
  assert.deepEqual(await ad.checarSaude(), { ok: true });
});

test('lerUltimaResposta leva pra página a mensagem e o conteúdo de cada candidato do site', async () => {
  const { pagina, ad } = montar('claude');
  pagina.responder = (t) => (t === 'ler' ? 'OK' : '#caixa');
  assert.equal(await ad.lerUltimaResposta(), 'OK');
  const script = pagina.scripts.at(-1) ?? '';
  assert.ok(script.includes(JSON.stringify(SITES_WEB.claude.resposta)), script);
});

test('seletoresDeResposta: a mensagem e, quando há, o conteúdo dentro dela', () => {
  assert.deepEqual(seletoresDeResposta([{ mensagem: '.m', conteudo: '.c' }, { mensagem: '.n' }]), [
    '.m',
    '.m .c',
    '.n',
  ]);
});

test('escolherForca no Gemini clica no nível pedido e confirma a opção marcada ao reabrir', async () => {
  const { pagina, ad } = montar('gemini');
  let leituras = 0;
  pagina.responder = (tipo) => {
    if (tipo === 'botao-modelo') return { rotulo: 'Gemini Pro', centro: { x: 10, y: 20 } };
    if (tipo === 'opcoes-forca') {
      const marcada = leituras++ > 0;
      return {
        niveis: [{ rotulo: 'Low', marcada, centro: { x: 30, y: 40 } }],
        acionadores: [],
      };
    }
    return [];
  };

  const r = await ad.escolherForca('baixo');
  assert.deepEqual(r, { botao: 'Gemini Pro', confirmado: true });
  assert.ok(pagina.chamadas.includes('clique:30,40'), 'clicou na opção do nível baixo');
  assert.ok(pagina.chamadas.includes('tecla:Escape'), 'fechou o seletor antes de confirmar');
});

test('escolherForca abre o controle de raciocínio e não confirma uma opção que continua desmarcada', async () => {
  const { pagina, ad } = montar('gemini');
  let leitura = 0;
  pagina.responder = (tipo) => {
    if (tipo === 'botao-modelo') return { rotulo: 'Gemini Pro', centro: { x: 10, y: 20 } };
    if (tipo === 'opcoes-forca') {
      leitura++;
      return leitura === 1
        ? {
            niveis: [{ rotulo: 'High', marcada: true, centro: { x: 30, y: 40 } }],
            acionadores: [{ rotulo: 'Thinking level: High', marcada: true, centro: { x: 50, y: 60 } }],
          }
        : {
            niveis: [
              { rotulo: 'Low', marcada: false, centro: { x: 30, y: 40 } },
              { rotulo: 'High', marcada: true, centro: { x: 70, y: 80 } },
            ],
            acionadores: [],
          };
    }
    return [];
  };

  const r = await ad.escolherForca('baixa');
  assert.equal(r.confirmado, false);
  assert.ok(pagina.chamadas.includes('clique:50,60'), 'abriu o submenu de raciocínio');
  assert.ok(pagina.chamadas.includes('clique:30,40'), 'tentou aplicar o nível baixo');
  assert.equal(pagina.chamadas.includes('tecla:Enter'), false, 'não enviou mensagem');
});

test('escolherForca recusa um nível desconhecido antes de mexer no seletor', async () => {
  const { pagina, ad } = montar('gemini');
  await assert.rejects(ad.escolherForca('ultra'), /força \(gemini\).*não reconheci/);
  assert.deepEqual(pagina.chamadas, []);
});

test('escolherForca fecha o seletor e falha fechado quando o nível pedido não aparece', async () => {
  const { pagina, ad } = montar('gemini');
  pagina.responder = (tipo) =>
    tipo === 'botao-modelo' ? { rotulo: 'Gemini Pro', centro: { x: 10, y: 20 } } : { niveis: [], acionadores: [] };

  await assert.rejects(ad.escolherForca('baixo'), /não achei o nível "baixo"/);
  assert.ok(pagina.chamadas.includes('tecla:Escape'), 'fechou o seletor que não tinha o nível solicitado');
  assert.equal(pagina.chamadas.includes('tecla:Enter'), false, 'não enviou mensagem');
});
