import { app, BaseWindow, ipcMain, Menu, session, shell, WebContentsView } from 'electron';
import type { IpcMainInvokeEvent, Session, WebContents } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { criarAdaptador, type AdaptadorDoSite } from '../adaptadores';
import { PaginaElectron } from '../adaptadores/pagina-electron';
import type { IaId } from '../nucleo/tipos';
import { IAS } from '../nucleo/tipos';
import {
  CANAL_COMANDO,
  CANAL_ESTADO,
  CANAL_PEDIR_ESTADO,
  remetenteValido,
  validarComando,
} from './ipc';
import type { Comando, EstadoDaBarra } from './ipc';
import { calcularLayout } from './layout';
import { opcoesDaBarra, opcoesDoPainel, PARTICAO_BARRA, PARTICAO_IAS } from './opcoes';
import { descreverLuz, INTERVALO_SEMAFORO_MS, Semaforo } from './semaforo';
import type { FonteDoPainel } from './semaforo';
import { decidirAbertura, SITES } from './sites';
import { comTempoLimite, relogioReal } from './tempo';
import { RESPOSTA_ESPERADA, testarAdaptador } from './teste-adaptadores';
import type { ResultadoDoPasso } from './teste-adaptadores';

const ALTURA_BARRA = 92;
const TEMPO_DO_RAIO_X_MS = 10_000;
const SMOKE = process.env['JANELA_SMOKE'] === '1';
const BLANK = process.env['JANELA_URLS'] === 'blank';
const USER_DATA = process.env['JANELA_USER_DATA'];

app.setName('janela-multi-ia');
app.setPath('userData', USER_DATA ?? join(app.getPath('appData'), 'janela-multi-ia'));

interface Painel {
  readonly ia: IaId;
  readonly nome: string;
  readonly url: string;
  view: WebContentsView | null;
  visivel: boolean;
  carregou: boolean;
  fonte: FonteDoPainel;
  /** O mesmo adaptador da fonte, com as medições do teste logado. */
  doSite: AdaptadorDoSite | null;
  teste: ResultadoDoPasso[];
}

const paineis: Painel[] = SITES.map((s) => ({
  ia: s.ia,
  nome: s.nome,
  url: BLANK ? 'about:blank' : s.url,
  view: null,
  visivel: true,
  carregou: false,
  fonte: null,
  doSite: null,
  teste: [],
}));

let janela: BaseWindow | null = null;
let barra: WebContentsView | null = null;
let testando = false;
let semaforo: Semaforo;
const URL_DA_BARRA = pathToFileURL(join(__dirname, '..', 'interface', 'index.html')).href;

function log(...partes: unknown[]): void {
  console.log('[janela]', ...partes);
}

function hostDe(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

// ---------- sessões ----------

function negarPermissoes(ses: Session, rotulo: string): void {
  ses.setPermissionRequestHandler((_wc, permissao, responder, detalhes) => {
    log(`permissão pedida (NEGADA) [${rotulo}]:`, permissao, hostDe(detalhes.requestingUrl ?? ''));
    responder(false);
  });
  ses.setPermissionCheckHandler((_wc, permissao, origem) => {
    log(`permissão checada (NEGADA) [${rotulo}]:`, permissao, hostDe(origem));
    return false;
  });
}

function configurarSessaoDasIas(ses: Session): void {
  ses.setSpellCheckerEnabled(false);
  negarPermissoes(ses, 'ia');
}

function configurarSessaoDaBarra(ses: Session): void {
  ses.setSpellCheckerEnabled(false);
  negarPermissoes(ses, 'barra');
  // A barra é local: nenhum pedido de rede sai dela.
  ses.webRequest.onBeforeRequest((d, cb) => {
    const permitido = d.url.startsWith('file://') || d.url.startsWith('devtools://');
    if (!permitido) log('barra: pedido de rede BLOQUEADO', hostDe(d.url));
    cb({ cancel: !permitido });
  });
}

// ---------- painéis das IAs ----------

function instrumentar(wc: WebContents, rotulo: string): void {
  wc.on('will-navigate', (_ev, url) => log(rotulo, 'will-navigate', hostDe(url)));
  wc.setWindowOpenHandler((d) => {
    const dec = decidirAbertura(d.url);
    log(rotulo, 'window-open', dec.acao, hostDe(d.url), '-', dec.motivo);
    if (dec.acao === 'popup') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { width: 520, height: 720, webPreferences: opcoesDoPainel() },
      };
    }
    if (dec.acao === 'externo') void shell.openExternal(d.url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', (filha) => instrumentar(filha.webContents, `${rotulo}/popup`));
}

function reposicionar(): void {
  if (!janela) return;
  const { width, height } = janela.getContentBounds();
  const abertos = paineis.filter((p) => p.view);
  const visiveis = abertos.filter((p) => p.visivel);
  const layout = calcularLayout(width, height, ALTURA_BARRA, visiveis.map((p) => p.ia));
  barra?.setBounds(layout.barra);
  for (const p of abertos) {
    const r = layout.paineis[p.ia];
    p.view?.setVisible(r !== undefined);
    if (r) p.view?.setBounds(r);
  }
}

function abrirPainel(p: Painel): void {
  if (!janela || p.view) return;
  const view = new WebContentsView({ webPreferences: opcoesDoPainel() });
  p.view = view;
  p.carregou = false;
  const wc = view.webContents;
  instrumentar(wc, p.ia);
  const carregado = (): void => {
    p.carregou = true;
    void semaforo.ciclo().then(enviarEstado);
  };
  wc.once('did-finish-load', carregado);
  wc.once('did-fail-load', carregado);
  try {
    const adaptador = criarAdaptador(p.ia, new PaginaElectron(wc));
    p.fonte = { adaptador };
    p.doSite = adaptador;
  } catch (e) {
    p.fonte = { erro: e instanceof Error ? e.message : String(e) };
    log(p.ia, 'sem adaptador:', p.fonte.erro);
  }
  janela.contentView.addChildView(view);
  reposicionar();
  void wc.loadURL(p.url).catch((e: unknown) => log(p.ia, 'loadURL falhou:', String(e)));
  log(p.ia, 'aberto');
  enviarEstado();
}

function fecharPainel(p: Painel): void {
  if (!janela || !p.view) return;
  const view = p.view;
  const wc = view.webContents;
  p.view = null;
  p.fonte = null;
  p.doSite = null;
  p.carregou = false;
  p.teste = [];
  janela.contentView.removeChildView(view);
  if (!wc.isDestroyed()) wc.close();
  semaforo.resetar(p.ia);
  reposicionar();
  log(p.ia, 'fechado (webContents destruído)');
  enviarEstado();
}

function alternarVisivel(p: Painel): void {
  if (!p.view) return;
  p.visivel = !p.visivel;
  reposicionar();
  log(p.ia, p.visivel ? 'mostrado' : 'escondido (continua gastando RAM)');
  enviarEstado();
}

function alternarAberto(p: Painel): void {
  if (p.view) fecharPainel(p);
  else {
    p.visivel = true;
    abrirPainel(p);
  }
}

// ---------- teste dos adaptadores ----------

async function testarAdaptadores(): Promise<void> {
  if (testando) return;
  testando = true;
  for (const p of paineis) p.teste = [];
  enviarEstado();
  log('TESTE dos adaptadores começou (1 mensagem por IA aberta)');
  try {
    // Um painel de cada vez: o foco e o teclado são do painel que está sendo testado.
    for (const p of paineis) {
      if (!p.view || p.fonte === null) continue;
      if ('erro' in p.fonte) {
        const r: ResultadoDoPasso = { passo: 'abrir-conversa-nova', ok: false, detalhe: p.fonte.erro };
        p.teste = [r];
        log(`TESTE ${p.ia}: ${r.passo} FALHOU - ${r.detalhe}`);
        continue;
      }
      const doSite = p.doSite;
      await testarAdaptador(
        p.fonte.adaptador,
        relogioReal,
        (r) => {
          p.teste = [...p.teste, r];
          log(`TESTE ${p.ia}: ${r.passo} ${r.ok ? 'ok' : 'FALHOU'} - ${r.detalhe}`);
          enviarEstado();
        },
        relogioReal,
        doSite === null
          ? undefined
          : {
              sonda: async () => (await doSite.botoesPertoDaCaixa())?.join(' | ') ?? 'caixa não achada',
              aoObservar: (linha) => log(`TESTE ${p.ia} viu ${linha}`),
            },
      );
      if (doSite !== null) await registrarRaioX(p.ia, doSite);
    }
  } finally {
    testando = false;
    log('TESTE dos adaptadores terminou');
    enviarEstado();
  }
}

/** Uma linha de JSON com a estrutura da página (nunca o texto), pra consertar seletor sem chutar. */
async function registrarRaioX(ia: IaId, doSite: AdaptadorDoSite): Promise<void> {
  try {
    const r = await comTempoLimite(doSite.raioX(RESPOSTA_ESPERADA), relogioReal, TEMPO_DO_RAIO_X_MS, `raioX(${ia})`);
    log(`RAIO-X ${ia} ${JSON.stringify(r)}`);
  } catch (e) {
    log(`RAIO-X ${ia} falhou: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---------- barra: estado e IPC ----------

function montarEstado(): EstadoDaBarra {
  return {
    testando,
    paineis: paineis.map((p) => ({
      ia: p.ia,
      nome: p.nome,
      aberto: p.view !== null,
      visivel: p.visivel,
      luz: semaforo.luz(p.ia),
      teste: p.teste,
    })),
  };
}

function enviarEstado(): void {
  const wc = barra?.webContents;
  if (!wc || wc.isDestroyed() || wc.isLoading()) return;
  wc.send(CANAL_ESTADO, montarEstado());
}

function remetenteDaBarra(ev: IpcMainInvokeEvent): boolean {
  if (!barra) return false;
  const ok = remetenteValido({
    idDoRemetente: ev.sender.id,
    idDaBarra: barra.webContents.id,
    urlDoQuadro: ev.senderFrame?.url ?? '',
    urlDaBarra: URL_DA_BARRA,
    quadroPrincipal: ev.senderFrame !== null && ev.senderFrame === ev.sender.mainFrame,
  });
  if (!ok) log('IPC REJEITADO: remetente que não é a página da barra', ev.senderFrame?.url ?? '(sem quadro)');
  return ok;
}

function executar(c: Comando): void {
  if (c.tipo === 'testar-adaptadores') {
    void testarAdaptadores();
    return;
  }
  const p = paineis.find((x) => x.ia === c.ia);
  if (!p) return;
  if (c.tipo === 'alternar-visivel') alternarVisivel(p);
  else alternarAberto(p);
}

function registrarIpc(): void {
  ipcMain.handle(CANAL_PEDIR_ESTADO, (ev) => {
    if (!remetenteDaBarra(ev)) throw new Error('remetente não autorizado');
    return montarEstado();
  });
  ipcMain.handle(CANAL_COMANDO, (ev, bruto: unknown) => {
    if (!remetenteDaBarra(ev)) throw new Error('remetente não autorizado');
    const c = validarComando(bruto);
    if (!c) {
      log('comando inválido da barra ignorado');
      return false;
    }
    executar(c);
    return true;
  });
}

function criarBarra(): WebContentsView {
  const view = new WebContentsView({ webPreferences: opcoesDaBarra(join(__dirname, 'preload-barra.js')) });
  const wc = view.webContents;
  // Barra não navega nem abre janela: é uma página só.
  wc.on('will-navigate', (ev) => {
    ev.preventDefault();
    log('barra: navegação BLOQUEADA', hostDe(ev.url));
  });
  wc.setWindowOpenHandler((d) => {
    log('barra: janela nova BLOQUEADA', hostDe(d.url));
    return { action: 'deny' };
  });
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
  wc.on('did-finish-load', enviarEstado);
  wc.on('console-message', (ev) => log('barra console:', ev.level, ev.message));
  void wc.loadFile(join(__dirname, '..', 'interface', 'index.html'));
  return view;
}

// ---------- smoke ----------

function webPrefsEfetivas(wc: WebContents): unknown {
  // Não consta no electron.d.ts 45.2.3; usa se existir em tempo de execução.
  const f = (wc as unknown as { getLastWebPreferences?: () => unknown }).getLastWebPreferences;
  return typeof f === 'function' ? f.call(wc) : 'indisponível nesta versão';
}

async function rodarSmoke(): Promise<void> {
  const esperaMax = Date.now() + 30_000;
  while (Date.now() < esperaMax && (barra?.webContents.isLoading() || !paineis.every((p) => p.carregou))) {
    await new Promise((r) => setTimeout(r, 100));
  }
  await semaforo.ciclo();
  enviarEstado();
  // Dá tempo da barra desenhar o estado que recebeu (prova que o script dela rodou sob a CSP).
  const limiteBarra = Date.now() + 5000;
  while (Date.now() < limiteBarra) {
    const n: unknown = await barra?.webContents.executeJavaScript('document.querySelectorAll(".luz.vermelha").length');
    if (n === IAS.length) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const ses = {
    ias: session.fromPartition(PARTICAO_IAS),
    barra: session.fromPartition(PARTICAO_BARRA),
  };
  const sonda = '({ janelaChaves: typeof window.janela === "object" ? Object.keys(window.janela) : null, require: typeof require, process: typeof process })';
  const doPainel: Record<string, unknown> = {};
  for (const p of paineis) {
    if (!p.view) continue;
    const wc = p.view.webContents;
    doPainel[p.ia] = {
      webPreferences: webPrefsEfetivas(wc),
      mesmaSessaoDasIas: wc.session === ses.ias,
      sessaoDaBarra: wc.session === ses.barra,
      mundoDaPagina: await wc.executeJavaScript(sonda),
    };
  }
  const wcBarra = barra!.webContents;
  const dadosBarra = {
    webPreferences: webPrefsEfetivas(wcBarra),
    mesmaSessaoDasIas: wcBarra.session === ses.ias,
    sessaoEmMemoria: !wcBarra.session.isPersistent(),
    sessaoDasIasPersistente: ses.ias.isPersistent(),
    url: wcBarra.getURL(),
    mundoDaPagina: await wcBarra.executeJavaScript(sonda),
    csp: await wcBarra.executeJavaScript(
      'document.querySelector(\'meta[http-equiv="Content-Security-Policy"]\')?.getAttribute("content") ?? null',
    ),
    pontosNaBarra: await wcBarra.executeJavaScript('document.querySelectorAll(".luz").length'),
    classesDasLuzes: await wcBarra.executeJavaScript(
      'Array.from(document.querySelectorAll(".luz")).map((e) => e.className)',
    ),
  };
  const estado = montarEstado();
  console.log(
    'SMOKE ' +
      JSON.stringify({
        userData: app.getPath('userData'),
        appName: app.getName(),
        barra: dadosBarra,
        paineis: doPainel,
        semaforo: estado.paineis.map((p) => ({ ia: p.ia, aberto: p.aberto, luz: p.luz })),
      }),
  );
  app.exit(0);
}

// ---------- início ----------

app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
});

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  configurarSessaoDasIas(session.fromPartition(PARTICAO_IAS));
  configurarSessaoDaBarra(session.fromPartition(PARTICAO_BARRA));
  semaforo = new Semaforo({
    ias: IAS,
    relogio: relogioReal,
    fonte: (ia) => {
      const p = paineis.find((x) => x.ia === ia);
      // Página ainda carregando conta como "ainda não checado" (cinza).
      return p?.view && p.carregou ? p.fonte : null;
    },
    aoMudar: (ia, antes, depois) => {
      log(`semáforo ${ia}: ${descreverLuz(antes)} -> ${descreverLuz(depois)}`);
      enviarEstado();
    },
  });
  registrarIpc();
  janela = new BaseWindow({ width: 1400, height: 900, title: 'Janela Multi-IA' });
  janela.on('resize', reposicionar);
  janela.on('closed', () => {
    janela = null;
    app.quit();
  });
  barra = criarBarra();
  janela.contentView.addChildView(barra);
  for (const p of paineis) abrirPainel(p);
  reposicionar();
  if (SMOKE) {
    void rodarSmoke();
    return;
  }
  setInterval(() => void semaforo.ciclo(), INTERVALO_SEMAFORO_MS);
});
