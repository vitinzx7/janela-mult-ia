import { app, BaseWindow, ipcMain, Menu, session, shell, View, WebContentsView } from 'electron';
import type { IpcMainInvokeEvent, Session, WebContents } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { criarAdaptador, type AdaptadorDoSite } from '../adaptadores';
import { PaginaElectron } from '../adaptadores/pagina-electron';
import type { IaId } from '../nucleo/tipos';
import {
  CANAL_COMANDO,
  CANAL_ESTADO,
  CANAL_MOLDURA_COMANDO,
  CANAL_MOLDURA_ESTADO,
  CANAL_MOLDURA_PEDIR_ESTADO,
  CANAL_PEDIR_ESTADO,
  remetenteValido,
  validarComandoDaMesa,
  validarComandoDaMoldura,
} from './ipc';
import type { ComandoDaMesa, ComandoDaMoldura, EstadoDaMesa, EstadoDaMoldura } from './ipc';
import { ALTURA_TITULO, BORDA, Mesa, areaDaPagina, type ChatId, type Retangulo } from './mesa';
import { opcoesDaBarra, opcoesDoPainel, PARTICAO_BARRA, PARTICAO_IAS } from './opcoes';
import { descreverLuz, INTERVALO_SEMAFORO_MS, Semaforo } from './semaforo';
import type { FonteDoPainel } from './semaforo';
import { decidirAbertura, SITES } from './sites';
import { comTempoLimite, relogioReal } from './tempo';
import { RESPOSTA_ESPERADA, testarAdaptador } from './teste-adaptadores';
import type { ResultadoDoPasso } from './teste-adaptadores';

/** Altura da barra de ferramentas da mesa; os chats ficam sempre abaixo dela. */
const ALTURA_BARRA = 44;
const TEMPO_DO_RAIO_X_MS = 10_000;
const SMOKE = process.env['JANELA_SMOKE'] === '1';
const BLANK = process.env['JANELA_URLS'] === 'blank';
const USER_DATA = process.env['JANELA_USER_DATA'];

app.setName('janela-multi-ia');
app.setPath('userData', USER_DATA ?? join(app.getPath('appData'), 'janela-multi-ia'));
// Páginas do mesmo site dividem um processo: as molduras (todas locais) ficam num só, e dois chats
// do mesmo site também. Sites diferentes continuam em processos separados. Medido no Electron 45:
// 5 molduras custam +5 MB assim, contra +330 MB com um processo cada.
app.commandLine.appendSwitch('process-per-site');

const NOME = Object.fromEntries(SITES.map((s) => [s.ia, s.nome])) as Readonly<Record<IaId, string>>;

/** As views de um chat aberto. A caixa junta a moldura (embaixo) e a página do site (em cima). */
interface ChatVivo {
  readonly id: ChatId;
  readonly ia: IaId;
  readonly rotulo: string;
  readonly caixa: View;
  readonly moldura: WebContentsView;
  readonly pagina: WebContentsView;
  carregou: boolean;
  fonte: FonteDoPainel;
  /** O mesmo adaptador da fonte, com as medições do teste logado. */
  doSite: AdaptadorDoSite | null;
  teste: ResultadoDoPasso[];
}

/** Na ordem em que foram abertos (é a ordem das fichas na barra). */
const vivos = new Map<ChatId, ChatVivo>();
let janela: BaseWindow | null = null;
let fundo: WebContentsView | null = null;
let mesa: Mesa;
let testando = false;
let semaforo: Semaforo;
const URL_DA_MESA = pathToFileURL(join(__dirname, '..', 'interface', 'index.html')).href;
const URL_DA_MOLDURA = pathToFileURL(join(__dirname, '..', 'interface', 'moldura.html')).href;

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

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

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
  // Mesa e molduras são locais: nenhum pedido de rede sai delas.
  ses.webRequest.onBeforeRequest((d, cb) => {
    const permitido = d.url.startsWith('file://') || d.url.startsWith('devtools://');
    if (!permitido) log('barra: pedido de rede BLOQUEADO', hostDe(d.url));
    cb({ cancel: !permitido });
  });
}

// ---------- páginas ----------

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

/** Mesa e molduras são uma página só cada: não navegam, não abrem janela, não embutem nada. */
function protegerPaginaLocal(wc: WebContents, rotulo: string): void {
  wc.on('will-navigate', (ev) => {
    ev.preventDefault();
    log(`${rotulo}: navegação BLOQUEADA`, hostDe(ev.url));
  });
  wc.setWindowOpenHandler((d) => {
    log(`${rotulo}: janela nova BLOQUEADA`, hostDe(d.url));
    return { action: 'deny' };
  });
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
  wc.on('console-message', (ev) => log(`${rotulo} console:`, ev.level, ev.message));
}

// ---------- a mesa e os chats ----------

function areaDaMesa(): Retangulo {
  const { width, height } = janela?.getContentBounds() ?? { width: 0, height: 0 };
  return { x: 0, y: ALTURA_BARRA, width, height: Math.max(0, height - ALTURA_BARRA) };
}

/** Põe as views de um chat onde a mesa diz que ele está. */
function aplicarQuadro(id: ChatId): void {
  const v = vivos.get(id);
  const c = mesa.pegar(id);
  if (v === undefined || c === undefined) return;
  v.caixa.setBounds(c.quadro);
  v.moldura.setBounds({ x: 0, y: 0, width: c.quadro.width, height: c.quadro.height });
  v.pagina.setBounds(areaDaPagina(c.quadro));
  v.caixa.setVisible(c.visivel);
}

/** Leva a caixa do chat pro topo da janela (re-adicionar uma view já presente a põe por cima). */
function empilharNoTopo(id: ChatId): void {
  const v = vivos.get(id);
  if (janela === null || v === undefined) return;
  janela.contentView.addChildView(v.caixa);
}

function trazerPraFrente(id: ChatId): void {
  if (!mesa.trazerPraFrente(id)) return;
  empilharNoTopo(id);
  enviarEstado();
}

function urlDoSite(ia: IaId): string {
  if (BLANK) return 'about:blank';
  return SITES.find((s) => s.ia === ia)?.url ?? 'about:blank';
}

function abrirChat(ia: IaId): void {
  if (janela === null) return;
  const c = mesa.adicionar(ia);
  const caixa = new View();
  const moldura = new WebContentsView({ webPreferences: opcoesDaBarra(join(__dirname, 'preload-moldura.js')) });
  const pagina = new WebContentsView({ webPreferences: opcoesDoPainel() });
  caixa.addChildView(moldura);
  caixa.addChildView(pagina);
  const v: ChatVivo = {
    id: c.id,
    ia,
    rotulo: `${NOME[ia]} ${c.numero}`,
    caixa,
    moldura,
    pagina,
    carregou: false,
    fonte: null,
    doSite: null,
    teste: [],
  };
  vivos.set(c.id, v);

  protegerPaginaLocal(moldura.webContents, `moldura ${c.id}`);
  moldura.webContents.on('did-finish-load', enviarEstado);
  void moldura.webContents.loadFile(join(__dirname, '..', 'interface', 'moldura.html'));

  const wc = pagina.webContents;
  instrumentar(wc, c.id);
  const carregado = (): void => {
    v.carregou = true;
    void semaforo.ciclo().then(enviarEstado);
  };
  wc.once('did-finish-load', carregado);
  wc.once('did-fail-load', carregado);
  // Clicar dentro de um chat de trás traz ele pra frente, como numa janela do sistema.
  wc.on('focus', () => trazerPraFrente(c.id));
  try {
    const adaptador = criarAdaptador(ia, new PaginaElectron(wc));
    v.fonte = { adaptador };
    v.doSite = adaptador;
  } catch (e) {
    v.fonte = { erro: mensagemDe(e) };
    log(c.id, 'sem adaptador:', v.fonte.erro);
  }

  janela.contentView.addChildView(caixa);
  aplicarQuadro(c.id);
  void wc.loadURL(urlDoSite(ia)).catch((e: unknown) => log(c.id, 'loadURL falhou:', String(e)));
  log(c.id, 'aberto em', JSON.stringify(c.quadro));
  enviarEstado();
}

function fecharChat(id: ChatId): void {
  const v = vivos.get(id);
  if (janela === null || v === undefined) return;
  vivos.delete(id);
  mesa.remover(id);
  janela.contentView.removeChildView(v.caixa);
  for (const wc of [v.pagina.webContents, v.moldura.webContents]) if (!wc.isDestroyed()) wc.close();
  semaforo.esquecer(id);
  log(id, 'fechado (webContents destruídos)');
  enviarEstado();
}

function reencaixarTudo(): void {
  if (janela === null) return;
  const { width, height } = janela.getContentBounds();
  fundo?.setBounds({ x: 0, y: 0, width, height });
  mesa.mudarArea(areaDaMesa());
  for (const id of vivos.keys()) aplicarQuadro(id);
}

// ---------- teste dos adaptadores ----------

async function testarAdaptadores(): Promise<void> {
  if (testando) return;
  testando = true;
  for (const v of vivos.values()) v.teste = [];
  enviarEstado();
  log(`TESTE dos adaptadores começou (1 mensagem por chat aberto: ${vivos.size})`);
  try {
    // Um chat de cada vez: o foco e o teclado são do chat que está sendo testado.
    for (const v of [...vivos.values()]) {
      if (!vivos.has(v.id) || v.fonte === null) continue;
      if ('erro' in v.fonte) {
        const r: ResultadoDoPasso = { passo: 'abrir-conversa-nova', ok: false, detalhe: v.fonte.erro };
        v.teste = [r];
        log(`TESTE ${v.id}: ${r.passo} FALHOU - ${r.detalhe}`);
        continue;
      }
      const doSite = v.doSite;
      await testarAdaptador(
        v.fonte.adaptador,
        relogioReal,
        (r) => {
          v.teste = [...v.teste, r];
          log(`TESTE ${v.id}: ${r.passo} ${r.ok ? 'ok' : 'FALHOU'} - ${r.detalhe}`);
          enviarEstado();
        },
        relogioReal,
        doSite === null
          ? undefined
          : {
              sonda: async () => (await doSite.botoesPertoDaCaixa())?.join(' | ') ?? 'caixa não achada',
              aoObservar: (linha) => log(`TESTE ${v.id} viu ${linha}`),
            },
      );
      if (doSite !== null && vivos.has(v.id)) await registrarRaioX(v.id, doSite);
    }
  } finally {
    testando = false;
    log('TESTE dos adaptadores terminou');
    enviarEstado();
  }
}

/** Uma linha de JSON com a estrutura da página (nunca o texto), pra consertar seletor sem chutar. */
async function registrarRaioX(id: ChatId, doSite: AdaptadorDoSite): Promise<void> {
  try {
    const r = await comTempoLimite(doSite.raioX(RESPOSTA_ESPERADA), relogioReal, TEMPO_DO_RAIO_X_MS, `raioX(${id})`);
    log(`RAIO-X ${id} ${JSON.stringify(r)}`);
  } catch (e) {
    log(`RAIO-X ${id} falhou: ${mensagemDe(e)}`);
  }
}

// ---------- estado e IPC ----------

function estadoDaMesa(): EstadoDaMesa {
  const frente = mesa.daFrente();
  return {
    alturaBarra: ALTURA_BARRA,
    ias: SITES.map((s) => ({ ia: s.ia, nome: s.nome })),
    testando,
    chats: [...vivos.values()].map((v) => ({
      id: v.id,
      ia: v.ia,
      rotulo: v.rotulo,
      visivel: mesa.pegar(v.id)?.visivel ?? false,
      frente: frente === v.id,
      luz: semaforo.luz(v.id),
      teste: v.teste,
    })),
  };
}

function estadoDaMoldura(v: ChatVivo): EstadoDaMoldura {
  return {
    rotulo: v.rotulo,
    ia: v.ia,
    frente: mesa.daFrente() === v.id,
    luz: semaforo.luz(v.id),
    alturaTitulo: ALTURA_TITULO,
    borda: BORDA,
  };
}

const pronta = (wc: WebContents | undefined): wc is WebContents => wc !== undefined && !wc.isDestroyed() && !wc.isLoading();

function enviarEstado(): void {
  const wc = fundo?.webContents;
  if (pronta(wc)) wc.send(CANAL_ESTADO, estadoDaMesa());
  for (const v of vivos.values()) {
    if (pronta(v.moldura.webContents)) v.moldura.webContents.send(CANAL_MOLDURA_ESTADO, estadoDaMoldura(v));
  }
}

function infoDo(ev: IpcMainInvokeEvent, idEsperado: number, urlEsperada: string) {
  return {
    idDoRemetente: ev.sender.id,
    idEsperado,
    urlDoQuadro: ev.senderFrame?.url ?? '',
    urlEsperada,
    quadroPrincipal: ev.senderFrame !== null && ev.senderFrame === ev.sender.mainFrame,
  };
}

function remetenteDaMesa(ev: IpcMainInvokeEvent): boolean {
  const ok = fundo !== null && remetenteValido(infoDo(ev, fundo.webContents.id, URL_DA_MESA));
  if (!ok) log('IPC REJEITADO: remetente que não é a mesa', ev.senderFrame?.url ?? '(sem quadro)');
  return ok;
}

/** A moldura não diz quem é: o chat sai do remetente. Uma moldura só mexe no próprio chat. */
function chatDaMoldura(ev: IpcMainInvokeEvent): ChatVivo | null {
  for (const v of vivos.values()) {
    if (remetenteValido(infoDo(ev, v.moldura.webContents.id, URL_DA_MOLDURA))) return v;
  }
  log('IPC REJEITADO: remetente que não é a moldura de um chat aberto', ev.senderFrame?.url ?? '(sem quadro)');
  return null;
}

function executarDaMesa(c: ComandoDaMesa): void {
  switch (c.tipo) {
    case 'testar-adaptadores':
      void testarAdaptadores();
      return;
    case 'adicionar-chat':
      abrirChat(c.ia);
      return;
    case 'mostrar-chat':
      if (!vivos.has(c.id) || !mesa.mostrar(c.id)) return;
      aplicarQuadro(c.id);
      empilharNoTopo(c.id);
      enviarEstado();
      return;
    default:
      return c satisfies never;
  }
}

function executarDaMoldura(v: ChatVivo, c: ComandoDaMoldura): void {
  switch (c.tipo) {
    case 'gesto-inicio':
      if (mesa.comecarGesto(v.id)) {
        empilharNoTopo(v.id);
        enviarEstado();
      }
      return;
    case 'gesto':
      if (mesa.gesto(v.id, c.lados, c.dx, c.dy) !== null) aplicarQuadro(v.id);
      return;
    case 'gesto-fim':
      mesa.terminarGesto(v.id);
      log(v.id, 'quadro', JSON.stringify(mesa.pegar(v.id)?.quadro));
      return;
    case 'esconder':
      if (mesa.esconder(v.id)) {
        aplicarQuadro(v.id);
        log(v.id, 'escondido (continua gastando RAM)');
        enviarEstado();
      }
      return;
    case 'fechar':
      // Responde ao IPC antes de destruir a própria página que pediu.
      setImmediate(() => fecharChat(v.id));
      return;
    default:
      return c satisfies never;
  }
}

function registrarIpc(): void {
  ipcMain.handle(CANAL_PEDIR_ESTADO, (ev) => {
    if (!remetenteDaMesa(ev)) throw new Error('remetente não autorizado');
    return estadoDaMesa();
  });
  ipcMain.handle(CANAL_COMANDO, (ev, bruto: unknown) => {
    if (!remetenteDaMesa(ev)) throw new Error('remetente não autorizado');
    const c = validarComandoDaMesa(bruto);
    if (!c) {
      log('comando inválido da mesa ignorado');
      return false;
    }
    executarDaMesa(c);
    return true;
  });
  ipcMain.handle(CANAL_MOLDURA_PEDIR_ESTADO, (ev) => {
    const v = chatDaMoldura(ev);
    if (v === null) throw new Error('remetente não autorizado');
    return estadoDaMoldura(v);
  });
  ipcMain.handle(CANAL_MOLDURA_COMANDO, (ev, bruto: unknown) => {
    const v = chatDaMoldura(ev);
    if (v === null) throw new Error('remetente não autorizado');
    const c = validarComandoDaMoldura(bruto);
    if (!c) {
      log(`comando inválido da moldura de ${v.id} ignorado`);
      return false;
    }
    executarDaMoldura(v, c);
    return true;
  });
}

function criarFundo(): WebContentsView {
  const view = new WebContentsView({ webPreferences: opcoesDaBarra(join(__dirname, 'preload-barra.js')) });
  protegerPaginaLocal(view.webContents, 'mesa');
  view.webContents.on('did-finish-load', enviarEstado);
  void view.webContents.loadFile(join(__dirname, '..', 'interface', 'index.html'));
  return view;
}

// ---------- smoke ----------

function webPrefsEfetivas(wc: WebContents): unknown {
  // Não consta no electron.d.ts 45.2.3; usa se existir em tempo de execução.
  const f = (wc as unknown as { getLastWebPreferences?: () => unknown }).getLastWebPreferences;
  return typeof f === 'function' ? f.call(wc) : 'indisponível nesta versão';
}

async function ate(cond: () => Promise<boolean> | boolean, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

async function rodarSmoke(): Promise<void> {
  const chats = [...vivos.values()];
  await ate(() => !fundo?.webContents.isLoading() && chats.every((v) => v.carregou && !v.moldura.webContents.isLoading()), 30_000);
  await semaforo.ciclo();
  enviarEstado();
  // Dá tempo das páginas desenharem o estado que receberam (prova que o script rodou sob a CSP).
  const js = (wc: WebContents, codigo: string): Promise<unknown> => wc.executeJavaScript(codigo);
  await ate(async () => (await js(fundo!.webContents, 'document.querySelectorAll(".ficha").length')) === chats.length, 5000);
  const sonda = '({ janela: typeof window.janela === "object" ? Object.keys(window.janela) : null, moldura: typeof window.moldura === "object" ? Object.keys(window.moldura) : null, require: typeof require, process: typeof process })';
  const ses = { ias: session.fromPartition(PARTICAO_IAS), barra: session.fromPartition(PARTICAO_BARRA) };
  const doChat: Record<string, unknown> = {};
  for (const v of chats) {
    doChat[v.id] = {
      quadro: mesa.pegar(v.id)?.quadro,
      pagina: {
        webPreferences: webPrefsEfetivas(v.pagina.webContents),
        sessaoDasIas: v.pagina.webContents.session === ses.ias,
        mundoDaPagina: await js(v.pagina.webContents, sonda),
      },
      moldura: {
        sessaoDaBarra: v.moldura.webContents.session === ses.barra,
        mundoDaPagina: await js(v.moldura.webContents, sonda),
        rotulo: await js(v.moldura.webContents, 'document.getElementById("rotulo")?.textContent ?? null'),
      },
    };
  }
  const wcMesa = fundo!.webContents;
  const metricas = app.getAppMetrics();
  console.log(
    'SMOKE ' +
      JSON.stringify({
        userData: app.getPath('userData'),
        mesa: {
          mesmaSessaoDasIas: wcMesa.session === ses.ias,
          sessaoEmMemoria: !wcMesa.session.isPersistent(),
          sessaoDasIasPersistente: ses.ias.isPersistent(),
          url: wcMesa.getURL(),
          mundoDaPagina: await js(wcMesa, sonda),
          csp: await js(wcMesa, 'document.querySelector(\'meta[http-equiv="Content-Security-Policy"]\')?.getAttribute("content") ?? null'),
          fichas: await js(wcMesa, 'Array.from(document.querySelectorAll(".ficha")).map((e) => e.textContent)'),
        },
        chats: doChat,
        renderizadores: metricas.filter((m) => m.type === 'Tab').length,
        semaforo: chats.map((v) => ({ id: v.id, luz: semaforo.luz(v.id) })),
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
    ids: () => [...vivos.keys()],
    relogio: relogioReal,
    fonte: (id) => {
      const v = vivos.get(id);
      // Página ainda carregando conta como "ainda não checado" (cinza).
      return v?.carregou ? v.fonte : null;
    },
    aoMudar: (id, antes, depois) => {
      log(`semáforo ${id}: ${descreverLuz(antes)} -> ${descreverLuz(depois)}`);
      enviarEstado();
    },
  });
  registrarIpc();
  janela = new BaseWindow({ width: 1400, height: 900, title: 'Janela Multi-IA' });
  janela.on('resize', reencaixarTudo);
  janela.on('closed', () => {
    janela = null;
    app.quit();
  });
  mesa = new Mesa(areaDaMesa());
  fundo = criarFundo();
  janela.contentView.addChildView(fundo);
  reencaixarTudo();
  log('janela aberta, conteúdo em', JSON.stringify(janela.getContentBounds()));
  // A arrumação de partida: um chat de cada IA, lado a lado. Daí em diante o Vitin arruma.
  for (const s of SITES) abrirChat(s.ia);
  if (SMOKE) {
    void rodarSmoke();
    return;
  }
  setInterval(() => void semaforo.ciclo(), INTERVALO_SEMAFORO_MS);
});
