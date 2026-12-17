// Teste de integração no Chromium de verdade, SEM rede: cada site é servido por um fixture local
// (protocol.handle intercepta o https do host do site; qualquer outra URL é recusada).
// Rodar com: npm run test:electron
import { app, BrowserWindow, Session, WebContentsView, session } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AdaptadorWeb } from '../../src/adaptadores/adaptador-web';
import { EscondedorDeBoletim } from '../../src/adaptadores/esconder-boletim';
import { PaginaElectron } from '../../src/adaptadores/pagina-electron';
import type { JeitoDeAnexar } from '../../src/adaptadores/scripts';
import { SITES_WEB, seletoresDeResposta } from '../../src/adaptadores/seletores';
import { relogioReal } from '../../src/janela/tempo';
import { linhasDe } from '../../src/janela/teste-adaptadores';
import { arquivoDeTeste, CONTEUDO_DO_TESTE, testarAnexo } from '../../src/janela/teste-anexo';
import { IAS, type IaId } from '../../src/nucleo/tipos';

const PASTA = join(__dirname, '..', '..', '..', 'test', 'electron', 'fixtures');
const TEXTO = 'primeira linha\nsegunda linha\n\nquarta linha depois de uma vazia';

// O que o raio-x deve achar em cada fixture (quem define é o fixture, não o site de verdade).
// Anexo: os 3 fixtures aceitam colar, como os sites no teste logado de 09/11. Dois aceitam também outro
// jeito, pra esses caminhos continuarem testados (o teste do anexo para no primeiro que dá certo).
const ESPERADO: Readonly<
  Record<IaId, { readonly parar: string; readonly resposta: string; readonly outroJeito: JeitoDeAnexar | null }>
> = {
  claude: { parar: '[data-testid=chat-input-stop]', resposta: 'div.standard-markdown{', outroJeito: null },
  chatgpt: { parar: 'aria-label="Stop"', resposta: 'div[data-markdown-text-style]{', outroJeito: 'input' },
  gemini: { parar: 'aria-label="Parar resposta"', resposta: 'message-content{', outroJeito: 'soltar' },
};

interface RaioXVisto {
  readonly contagens?: { readonly resposta?: Readonly<Record<string, string>> };
  readonly ultimaResposta?: Readonly<Record<string, readonly string[]>>;
  readonly ondeAparece?: readonly (readonly string[])[];
}

const dorme = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function ate(cond: () => Promise<boolean>, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await cond()) return true;
    await dorme(40);
  }
  return false;
}

// Uma sessão só, com um handler que escolhe o fixture pelo host (os três sites, mesma sessão). O caminho
// /conversa-longa serve a página da conversa longa daquele site.
function servirFixtures(ses: Session, recusadas: string[]): void {
  const html = new Map(IAS.map((ia) => [SITES_WEB[ia].host, readFileSync(join(PASTA, `${ia}.html`), 'utf8')]));
  const longa = new Map(
    IAS.map((ia) => [SITES_WEB[ia].host, readFileSync(join(PASTA, `${ia}-conversa.html`), 'utf8')]),
  );
  ses.protocol.handle('https', (req) => {
    const u = new URL(req.url);
    const pagina = u.pathname.startsWith('/conversa-longa') ? longa.get(u.hostname) : html.get(u.hostname);
    if (pagina !== undefined) return new Response(pagina, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    recusadas.push(req.url);
    return new Response('sem rede no teste', { status: 403 });
  });
}

async function testarSite(ia: IaId, ses: Session, recusadas: string[]): Promise<string[]> {
  const falhas: string[] = [];
  const confere = (ok: boolean, o_que: string): void => {
    console.log(`  ${ok ? 'ok  ' : 'FALHA'} ${o_que}`);
    if (!ok) falhas.push(o_que);
  };

  const antes = recusadas.length;
  // show: true porque janela escondida não recebe teclado (sob xvfb não aparece nada de verdade).
  const janela = new BrowserWindow({ show: true, width: 900, height: 700 });
  const view = new WebContentsView({
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  janela.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 900, height: 700 });
  const wc = view.webContents;
  const ad = new AdaptadorWeb(ia, new PaginaElectron(wc));
  // O mundo principal da página (só pro teste espiar; o adaptador usa o mundo isolado).
  const espiar = async <T>(js: string): Promise<T> => (await wc.executeJavaScript(js)) as T;
  const caixaTexto = (): Promise<string> => espiar<string>('document.querySelector("[contenteditable]").innerText');
  const mensagens = (): Promise<string[]> =>
    espiar<string[]>('[...document.querySelectorAll(".user")].map(e => e.dataset.texto ?? "")');

  try {
    await ad.abrirConversaNova();
    confere(wc.getURL() === SITES_WEB[ia].urlConversaNova, 'abrirConversaNova abriu a url da conversa nova');
    confere((await ad.checarSaude()).ok, 'saúde ok com a página aberta');
    confere(
      (await ad.lerUltimaResposta()) === 'resposta antiga',
      'lerUltimaResposta devolve só a última (a antiga, antes de enviar)',
    );
    confere(!(await ad.estaGerando()), 'estaGerando é false antes de enviar');
    confere(
      (await ad.lerUltimaPergunta()) === 'pergunta antiga',
      'lerUltimaPergunta devolve a pergunta antiga antes de enviar',
    );
    const botoesAntes = (await ad.botoesPertoDaCaixa()) ?? [];
    confere(
      botoesAntes.some((b) => b.includes('[data-testid=send-button]')),
      `antes de enviar, os botões perto da caixa mostram o de enviar (${botoesAntes.join(' | ')})`,
    );
    confere(!botoesAntes.join(' ').includes('@'), 'rótulo com @ não sai na lista de botões');

    await espiar('document.querySelector("[contenteditable]").textContent = "lixo que ja estava"');
    await ad.escrever(TEXTO);
    const naCaixa = (await caixaTexto()).replace(/\n+$/, '');
    confere(!naCaixa.includes('lixo'), 'escrever substituiu o que estava na caixa');
    confere(naCaixa === TEXTO, `texto de várias linhas inteiro na caixa (achei ${JSON.stringify(naCaixa)})`);
    confere((await mensagens()).length === 1, 'nada foi enviado antes da hora (só a pergunta antiga)');

    await ad.enviar();
    confere(await ate(() => ad.estaGerando(), 3000), 'estaGerando virou true depois de enviar');
    const botoesGerando = (await ad.botoesPertoDaCaixa()) ?? [];
    confere(
      botoesGerando.some((b) => b.includes(ESPERADO[ia].parar)),
      `gerando, os botões perto da caixa mostram o de parar (${botoesGerando.join(' | ')})`,
    );
    let parcial: string | null = null;
    confere(
      await ate(async () => {
        parcial = await ad.lerUltimaResposta();
        return parcial !== null && parcial !== 'resposta antiga';
      }, 3000),
      'durante a geração a última resposta já é a nova (parcial)',
    );
    confere(await ate(async () => !(await ad.estaGerando()), 5000), 'estaGerando voltou a false no fim');

    const msgs = await mensagens();
    confere(msgs.length === 2 && msgs[1] === TEXTO, 'o texto chegou inteiro numa mensagem só');
    const pergunta = await ad.lerUltimaPergunta();
    confere(
      pergunta !== null && linhasDe(pergunta) === linhasDe(TEXTO),
      `lerUltimaPergunta devolve a pergunta nova, sem rótulo escondido (${JSON.stringify(pergunta)})`,
    );
    confere(
      (await ad.lerUltimaResposta()) === `RESPOSTA: ${TEXTO}`,
      'lerUltimaResposta devolve a resposta nova completa (não a antiga)',
    );
    confere((await caixaTexto()).trim() === '', 'caixa esvaziou depois de enviar');
    confere((await ad.checarSaude()).ok, 'saúde ok no fim');

    // A mensagem do primeiro candidato de resposta: a antiga e a nova.
    const primeiro = seletoresDeResposta(SITES_WEB[ia].resposta)[0] ?? '';
    const raio = (await ad.raioX('RESPOSTA')) as RaioXVisto;
    confere(
      !/secreta|segredo|@|primeira linha/.test(JSON.stringify(raio)),
      'o raio-x não traz texto da página (título de conversa, @, a conversa)',
    );
    confere(
      (raio.contagens?.resposta?.[primeiro] ?? '').startsWith('2 '),
      `o raio-x conta as 2 respostas (${JSON.stringify(raio.contagens?.resposta)})`,
    );
    confere(
      (raio.ondeAparece ?? []).some((c) => c[0]?.startsWith(ESPERADO[ia].resposta) === true),
      `o raio-x acha a resposta pelo texto procurado (${JSON.stringify(raio.ondeAparece)})`,
    );
    confere((raio.ultimaResposta?.[primeiro] ?? []).length > 0, 'o raio-x esboça a última resposta');

    const d = await ad.diagnosticar();
    confere(d.caixa !== null, `diagnosticar acha a caixa (${d.caixa})`);

    // Escrever de novo (retentativa da fila): não pode dobrar.
    await ad.escrever('so isto');
    confere((await caixaTexto()).trim() === 'so isto', 'escrever de novo substitui em vez de acrescentar');

    // Teste do anexo: abre conversa nova e anexa sem enviar. O arquivo nasce no mundo isolado; quem
    // lê é o JavaScript da página (outro mundo): se o conteúdo chega inteiro, o caminho funciona.
    const linhas: string[] = [];
    const anexo = await testarAnexo(ad, arquivoDeTeste('teste1'), relogioReal, (l) => linhas.push(l), {
      esperaMs: 1500,
    });
    confere(
      anexo.jeito === 'colar',
      `o teste do anexo para no colar, como nos sites: ${anexo.jeito} (${linhas.join(' / ')})`,
    );
    const conteudos = (): Promise<string[]> =>
      espiar<string[]>('[...document.querySelectorAll(".anexo")].map(a => a.dataset.conteudo)');
    const anexados = (await ate(async () => (await conteudos()).length > 0, 2000)) ? await conteudos() : [];
    confere(anexados.length === 1, `um anexo só: parou no primeiro jeito que deu certo (${anexados.length})`);
    confere(anexados[0] === CONTEUDO_DO_TESTE, `a página leu o arquivo inteiro (${JSON.stringify(anexados[0])})`);
    confere(
      !/secreta|segredo|@|pergunta antiga|Arquivo de teste/.test(linhas.join(' ')),
      'as linhas do teste do anexo não trazem texto da página',
    );

    const outro = ESPERADO[ia].outroJeito;
    if (outro !== null) {
      const t = await ad.tentarAnexar(outro, { nome: 'anexo-outro1.txt', conteudo: 'pelo outro caminho' });
      const apareceu = await ate(async () => (await conteudos()).includes('pelo outro caminho'), 2000);
      confere(t.disparou && apareceu, `o ${outro} também anexa, com o conteúdo inteiro (${t.detalhe})`);
    }

    // A operação de verdade: anexa do jeito do site e só dá certo quando o nome aparece.
    await ad.anexar({ nome: 'memoria-abc123.txt', conteudo: 'memória do grupo' });
    confere(
      await ate(async () => (await conteudos()).includes('memória do grupo'), 2000),
      `anexar põe o arquivo na caixa, com o conteúdo inteiro (${JSON.stringify(await conteudos())})`,
    );
    let repetido = '';
    try {
      await ad.anexar({ nome: 'memoria-abc123.txt', conteudo: 'de novo' });
    } catch (e) {
      repetido = e instanceof Error ? e.message : String(e);
    }
    confere(
      /já tem/.test(repetido),
      `anexar com um nome que já está na página é erro, em vez de dar certo sem conferir (${repetido})`,
    );
    confere((await mensagens()).length === 1, 'anexar e o teste do anexo não enviaram nada');

    // Seletor de modelo: cada fixture imita o que a medição de 09/11 viu no site (ver os comentários neles).
    await ad.abrirConversaNova();
    const modelos = await ad.medirSeletorDeModelo();
    if (ia === 'claude') {
      confere(
        modelos.clicado?.includes('Opus 5') === true,
        `a medição clicou no seletor de modelo (${JSON.stringify(modelos)})`,
      );
      confere(
        ['Opus 5', 'Sonnet 5', 'Haiku 5'].every((m) => modelos.opcoes.some((o) => o.includes(`"${m}"`))),
        `a medição leu as opções do menu (${JSON.stringify(modelos.opcoes)})`,
      );
      confere(modelos.fechou === true, 'o Esc fechou o menu da medição');
      confere(!modelos.candidatos.some((c) => c.includes('Upgrade')), 'botão de assinatura nem entra na lista');
      confere(
        (await espiar<string | undefined>('document.body.dataset.upgrade')) === undefined,
        'nunca clica no botão de assinatura',
      );
    }
    const modeloEsperado = {
      claude: { opcoes: ['Opus 5', 'Sonnet 5', 'Haiku 5'], atual: 'Opus 5', escolher: 'Sonnet 5' },
      chatgpt: { opcoes: ['GPT-6 Astra', 'GPT-6 Sol'], atual: 'GPT-6 Astra', escolher: 'GPT-6 Sol' },
      gemini: { opcoes: ['Rápido', 'Pensamento', 'Pro'], atual: null, escolher: 'Pro' },
    }[ia];
    const lidos = await ad.lerModelos();
    confere(
      JSON.stringify(lidos.opcoes) === JSON.stringify(modeloEsperado.opcoes),
      `lerModelos leu só os modelos (${JSON.stringify(lidos)})`,
    );
    confere(lidos.atual === modeloEsperado.atual, `lerModelos viu qual está marcado (${lidos.atual})`);
    const menuAberto = (): Promise<boolean> => espiar<boolean>('!document.getElementById("menu-modelo").hidden');
    confere(!(await menuAberto()), 'depois de ler, o menu ficou fechado');
    const depois = await ad.escolherModelo(modeloEsperado.escolher);
    confere(depois.confirmado, `escolherModelo trocou e confirmou o modelo (${JSON.stringify(depois)})`);
    confere(!(await menuAberto()), 'depois de escolher, o menu ficou fechado (mesmo quando o site deixa aberto)');
    let semOpcao = '';
    try {
      await ad.escolherModelo('Modelo que não existe');
    } catch (e) {
      semOpcao = e instanceof Error ? e.message : String(e);
    }
    confere(
      /não achei/.test(semOpcao) && !(await menuAberto()),
      `opção que não existe é erro e o menu fecha (${semOpcao})`,
    );
    confere((await mensagens()).length === 1, 'mexer no modelo não enviou nada');

    // O id da conversa vem do endereço, no jeito de cada site; conversa nova (sem id) é null.
    confere(ad.conversaAtual() === null, `conversa nova não tem id (${wc.getURL()})`);
    const caminho = { claude: '/chat/abc-123', chatgpt: '/c/abc-123', gemini: '/app/abc-123' }[ia];
    await wc.loadURL(`https://${SITES_WEB[ia].host}${caminho}`);
    confere(ad.conversaAtual() === 'abc-123', `o id da conversa sai do endereço (${ad.conversaAtual()})`);

    // Esconder o bloco do boletim: some da tela (altura zero) mas continua no texto que a janela lê, e só vale
    // pra marca registrada. A página de /chat/abc-123 acabou de carregar: o mundo isolado começou do zero.
    const leitura = SITES_WEB[ia].resposta[0];
    const esconde = new EscondedorDeBoletim(new PaginaElectron(wc), SITES_WEB[ia].resposta);
    await esconde.registrar('K7Q2');
    const bloco = (marca: string): string =>
      `<p>[[BOLETIM ${marca}]]</p><p>pedido: fazer x</p><p>entregue: y</p><p>falta: concluído</p><p>[[FIM ${marca}]]</p>`;
    await espiar(
      `(() => { const m = [...document.querySelectorAll(${JSON.stringify(leitura?.mensagem)})].at(-1); const c = m.querySelector(${JSON.stringify(leitura?.conteudo)}); c.innerHTML = '<p>Segue:</p>' + ${JSON.stringify(bloco('K7Q2'))} + ${JSON.stringify(bloco('ZZZZ'))}; })()`,
    );
    const alturas = (): Promise<{ escondidos: number[]; visiveis: string[] }> =>
      espiar(
        `(() => { const m = [...document.querySelectorAll(${JSON.stringify(leitura?.mensagem)})].at(-1);
          const ps = [...m.querySelectorAll('p')];
          return {
            escondidos: ps.filter((p) => p.getBoundingClientRect().height === 0).map((p) => ps.indexOf(p)),
            visiveis: ps.filter((p) => p.getBoundingClientRect().height > 0).map((p) => p.textContent),
          }; })()`,
      );
    const vistos = await ate(async () => (await alturas()).escondidos.length === 5, 2000);
    const tela = await alturas();
    confere(
      vistos && tela.escondidos.join() === '1,2,3,4,5',
      `o bloco do boletim com a marca registrada some da tela (${JSON.stringify(tela.escondidos)})`,
    );
    confere(
      tela.visiveis.includes('Segue:') && tela.visiveis.includes('[[BOLETIM ZZZZ]]'),
      'o texto de fora do bloco e o bloco com marca que a janela não emitiu continuam na tela',
    );
    const lida = (await ad.lerUltimaResposta()) ?? '';
    confere(
      lida.includes('[[BOLETIM K7Q2]]') && lida.includes('pedido: fazer x') && lida.includes('[[FIM K7Q2]]'),
      'a janela continua lendo o bloco inteiro (o jeito de esconder não tira do innerText)',
    );
    // Recarrega: o mundo isolado zera, e instalar() devolve o esconderijo com as marcas guardadas.
    await wc.loadURL(`https://${SITES_WEB[ia].host}${caminho}`);
    await esconde.instalar();
    await espiar(
      `(() => { const m = [...document.querySelectorAll(${JSON.stringify(leitura?.mensagem)})].at(-1); m.querySelector(${JSON.stringify(leitura?.conteudo)}).innerHTML = ${JSON.stringify(bloco('K7Q2'))}; })()`,
    );
    confere(
      await ate(async () => (await alturas()).escondidos.length === 5, 2000),
      'depois de recarregar a página, instalar() volta a esconder o bloco',
    );

    // Conversa longa: a leitura inteira rola a página (lista virtualizada no Claude, carregamento no topo no Gemini).
    await wc.loadURL(`https://${SITES_WEB[ia].host}/conversa-longa`);
    const conversa = await ad.lerConversa();
    const resumo = ad.ultimaColheita();
    const esperado = Array.from({ length: 20 }, (_, i) => [
      { autor: 'usuario', texto: `pergunta ${i + 1}` },
      { autor: 'ia', texto: `resposta ${i + 1}` },
    ]).flat();
    confere(
      JSON.stringify(conversa) === JSON.stringify(esperado),
      `lerConversa lê as 20 trocas em ordem, sem rótulo escondido (${conversa.length} mensagens; ${JSON.stringify(resumo)})`,
    );
    if (ia === 'claude') {
      confere(
        resumo !== null && resumo.antes.perguntas < 20 && resumo.indices?.buracos === 0,
        `Claude: a página só tinha um pedaço, e a colheita juntou tudo pelo data-index (${JSON.stringify(resumo?.antes)}, ${JSON.stringify(resumo?.indices)})`,
      );
    }
    if (ia === 'gemini')
      confere(
        (resumo?.carregamentos ?? 0) > 0,
        `Gemini: subir até o topo carregou as antigas (${resumo?.carregamentos})`,
      );
    confere(
      await espiar<boolean>(
        '(() => { const r = document.getElementById("rolagem"); return r.scrollTop + r.clientHeight >= r.scrollHeight - 4; })()',
      ),
      'no fim a conversa volta pro fim, onde estava',
    );
    confere(
      !/pergunta \d|resposta \d|Você disse/.test(JSON.stringify(resumo)),
      'o resumo da colheita (o que vai pro log) não traz texto da conversa',
    );
  } catch (e) {
    confere(false, `exceção: ${e instanceof Error ? e.message : String(e)}`);
  }
  confere(recusadas.length === antes, `nenhuma requisição fora do fixture (${recusadas.slice(antes).join(', ')})`);

  janela.close();
  await dorme(200);
  return falhas;
}

async function principal(): Promise<number> {
  // Sem isto o app sai sozinho quando a janela de um site fecha, antes do próximo.
  app.on('window-all-closed', () => undefined);
  await app.whenReady();
  const ses = session.fromPartition('teste-janela-multi-ia');
  const recusadas: string[] = [];
  servirFixtures(ses, recusadas);
  let total = 0;
  for (const ia of IAS) {
    console.log(`\n== ${ia} ==`);
    const falhas = await testarSite(ia, ses, recusadas);
    console.log(`-> ${ia}: ${falhas.length === 0 ? 'PASSOU' : `${falhas.length} falha(s)`}`);
    total += falhas.length;
  }
  console.log(`\n${total === 0 ? 'TUDO PASSOU' : `${total} FALHA(S)`}`);
  return total === 0 ? 0 : 1;
}

principal().then(
  (codigo) => app.exit(codigo),
  (e) => {
    console.error(e);
    app.exit(2);
  },
);
