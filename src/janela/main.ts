import { app, BaseWindow, clipboard, ipcMain, Menu, screen, session, shell, View, WebContentsView } from 'electron';
import type { IpcMainInvokeEvent, Session, WebContents } from 'electron';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { criarAdaptador, type AdaptadorDoSite } from '../adaptadores';
import type { ModelosDoChat } from '../adaptadores/adaptador-web';
import { EscondedorDeBoletim } from '../adaptadores/esconder-boletim';
import { PaginaElectron } from '../adaptadores/pagina-electron';
import { SITES_WEB } from '../adaptadores/seletores';
import { LIMITE_DO_OBJETIVO } from '../nucleo/coordenacao';
import { LIMITE_POR_CAMPO_DO_COORDENADOR } from '../nucleo/coordenador';
import { Nucleo, type AnexoDaMemoria } from '../nucleo/nucleo';
import { LIMITE_POR_CAMPO } from '../nucleo/tarefas';
import { IAS } from '../nucleo/tipos';
import type { IaId, Modo, Resultado, Tarefa, TarefaId } from '../nucleo/tipos';
import {
  CANAL_COMANDO,
  CANAL_ESTADO,
  CANAL_MOLDURA_COMANDO,
  CANAL_MOLDURA_ESTADO,
  CANAL_MOLDURA_PEDIR_ESTADO,
  CANAL_PAINEL_COMANDO,
  CANAL_PAINEL_ESTADO,
  CANAL_PAINEL_PEDIR_ESTADO,
  CANAL_PAINEL_TAREFAS,
  CANAL_PEDIR_ESTADO,
  remetenteValido,
  tarefaNaTela,
  tituloDaTarefa,
  validarComandoDaMesa,
  validarComandoDaMoldura,
  validarComandoDeTarefas,
  validarComandoDoPainel,
} from './ipc';
import type {
  AbaDoPainel,
  AcaoDoChat,
  AvisoDaTarefa,
  ChatNoPainel,
  ComandoDaMesa,
  ComandoDaMoldura,
  ComandoDeTarefas,
  ComandoDoPainel,
  CoordenadorNaTela,
  EstadoDaMesa,
  EstadoDaMoldura,
  EstadoDoPainel,
  PapelNaLigacao,
  TarefasNaTela,
} from './ipc';
import { escreverArrumacao, lerArrumacao, VERSAO_DA_ARRUMACAO, type Arrumacao } from './arrumacao';
import { CORES_DOS_GRUPOS, coresDosGrupos } from './cores';
import { pontasDaLinha } from './plugues';
import { ALTURA_TITULO, BORDA, Mesa, areaDaPagina, type ChatArrumado, type ChatId, type Retangulo } from './mesa';
import { opcoesDaBarra, opcoesDoPainel, PARTICAO_BARRA, PARTICAO_IAS } from './opcoes';
import { descreverLuz, INTERVALO_SEMAFORO_MS, Semaforo } from './semaforo';
import type { FonteDoPainel } from './semaforo';
import { escolherNavegador, type EscolhaDeNavegador } from './navegador';
import { decidirAbertura, enderecoDaConversa, SITES } from './sites';
import { comTempoLimite, relogioReal } from './tempo';
import { RESPOSTA_ESPERADA, testarAdaptador } from './teste-adaptadores';
import type { ResultadoDoPasso } from './teste-adaptadores';
import { arquivoDeTeste, testarAnexo } from './teste-anexo';

/** Altura da barra de ferramentas da mesa; os chats ficam sempre abaixo dela. */
const ALTURA_BARRA = 44;
/** Altura da caixa de comparar, embaixo da janela; no modo comparar os chats ficam acima dela. */
const ALTURA_COMPARAR = 104;
const TEMPO_DO_RAIO_X_MS = 10_000;
/** O painel (fila e linhas) fica na direita, por cima dos chats. */
const LARGURA_PAINEL = 400;
/** De quanto em quanto tempo a janela lê a última resposta de cada mestre, procurando blocos. */
const INTERVALO_VARREDURA_MS = 2000;
const TEMPO_DO_AVISO_MS = 15_000;
/** De quanto em quanto tempo a janela olha os chats das tarefas (ADR 0002: poucos segundos) e chama a fila. */
const INTERVALO_TAREFAS_MS = 3000;
/** Quanto a janela espera o site da tarefa nova carregar e mostrar a caixa antes de desistir (tenta de novo depois). */
const TEMPO_PRA_ABRIR_TAREFA_MS = 45_000;
/** Quantas decisões do registro a tela mostra (as mais novas). */
const DECISOES_NA_TELA = 20;
/** O texto da memória vai pro painel a cada mudança: acima disso, só o fim (o anexo leva tudo). */
const LIMITE_DO_TEXTO_DA_MEMORIA = 50_000;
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
  /**
   * Esconde na tela o bloco do boletim da IA. Quem emitir o pedido de boletim (a G) chama `registrar(marca)`
   * aqui; sem marca registrada, ele não esconde nada.
   */
  esconderBoletim: EscondedorDeBoletim | null;
  /** As marcas que este chat já mandou esconder (as que faltam vêm da coordenação). */
  readonly marcasEscondidas: Set<string>;
  /** A tarefa pra qual a janela abriu este chat (null num chat da mesa comum). Não é salvo na arrumação. */
  readonly tarefa: TarefaId | null;
  teste: ResultadoDoPasso[];
  /** O jeito que o último teste do anexo achou (null = ainda não testado). */
  anexo: string | null;
  /** O que a medição do seletor de modelo achou (null = ainda não medido). */
  modelos: string | null;
  /** O seletor de modelo, como foi lido da última vez (null = ainda não leu). */
  modelo: ModelosDoChat | null;
}

/** Na ordem em que foram abertos (é a ordem das fichas na barra). */
const vivos = new Map<ChatId, ChatVivo>();
let janela: BaseWindow | null = null;
let fundo: WebContentsView | null = null;
let painel: WebContentsView | null = null;
let painelAberto = false;
let abaDoPainel: AbaDoPainel = 'config';
/** A cor de cada chat que está em grupo (índice em CORES_DOS_GRUPOS); estável enquanto o grupo cresce. */
let coresAtuais = new Map<ChatId, number>();
let mesa: Mesa;
let nucleo: Nucleo;
/** O chat de onde sai a linha que o Vitin está ligando (null = nenhuma ligação em andamento). */
let ligandoDe: ChatId | null = null;
/** Última mensagem pro Vitin, mostrada na barra e no painel até o próximo aviso ou o tempo passar. */
let aviso: string | null = null;
let limparAviso: ReturnType<typeof setTimeout> | null = null;
let pendentesVistos = 0;
let varrendo = false;
let leituraDoCoordenador: Promise<readonly string[]> | null = null;
let olhandoTarefas = false;
let testando = false;
/** A caixa de comparar: se está mandando agora e quantos envios já deram certo (a caixa se esvazia a cada um). */
const compararAgora = { enviando: false, enviados: 0 };
/** Chats com a conversa sendo lida (a página rola sozinha): um pedido de cada vez por chat. */
const lendoConversa = new Set<ChatId>();
/** Chats com a janela mexendo no seletor de modelo: o foco que isso causa não conta como clique do Vitin. */
const mexendoNoModelo = new Set<ChatId>();
let semaforo: Semaforo;
const URL_DA_MESA = pathToFileURL(join(__dirname, '..', 'interface', 'index.html')).href;
const URL_DA_MOLDURA = pathToFileURL(join(__dirname, '..', 'interface', 'moldura.html')).href;
const URL_DO_PAINEL = pathToFileURL(join(__dirname, '..', 'interface', 'painel.html')).href;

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

// ---------- navegador externo (links que saem dos chats) ----------

/** Checa se um executável está no PATH (ou é um caminho absoluto executável). */
function existeNoPath(comando: string): boolean {
  try {
    execFileSync('which', [comando], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Decidido uma vez por sessão (o PATH não muda enquanto o app roda). */
let escolhaDoNavegador: EscolhaDeNavegador | null = null;

function navegadorExterno(): EscolhaDeNavegador {
  if (escolhaDoNavegador === null) {
    escolhaDoNavegador = escolherNavegador(process.env['JANELA_NAVEGADOR'], existeNoPath);
    const onde = escolhaDoNavegador.tipo === 'comando' ? escolhaDoNavegador.comando : 'navegador do sistema';
    log('navegador externo:', onde, '-', escolhaDoNavegador.motivo);
  }
  return escolhaDoNavegador;
}

/**
 * Abre um link externo no Edge (ou no comando da config), caindo pro navegador do sistema se não houver
 * comando ou o spawn falhar. A url já é https validada (decidirAbertura) e vai como um argumento só do
 * spawn (sem shell), então não há injeção de comando.
 */
function abrirExterno(url: string): void {
  const escolha = navegadorExterno();
  if (escolha.tipo === 'sistema') {
    void shell.openExternal(url);
    return;
  }
  try {
    const filho = spawn(escolha.comando, [url], { detached: true, stdio: 'ignore' });
    filho.once('error', (e) => {
      log('navegador externo falhou, caindo pro do sistema:', mensagemDe(e));
      void shell.openExternal(url);
    });
    filho.unref();
  } catch (e) {
    log('navegador externo falhou, caindo pro do sistema:', mensagemDe(e));
    void shell.openExternal(url);
  }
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
    if (dec.acao === 'externo') abrirExterno(d.url);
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

const comparando = (): boolean => nucleo.foto().modo === 'comparar';
/** Quanto a caixa de comparar ocupa embaixo (0 fora do modo comparar). */
const alturaDeBaixo = (): number => (comparando() ? ALTURA_COMPARAR : 0);

function areaDaMesa(): Retangulo {
  const { width, height } = janela?.getContentBounds() ?? { width: 0, height: 0 };
  return { x: 0, y: ALTURA_BARRA, width, height: Math.max(0, height - ALTURA_BARRA - alturaDeBaixo()) };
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
  // O painel fica por cima de qualquer chat: a fila de aprovação nunca fica escondida.
  if (painel !== null) janela.contentView.addChildView(painel);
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

/**
 * Abre um chat novo da IA, ou reabre um salvo (mesmo número e lugar). Devolve o id, ou null sem janela. Num chat
 * de tarefa, `tarefa` diz qual e `url` é a conversa dela (sem url, abre conversa nova no site).
 */
function abrirChat(
  ia: IaId,
  salvo?: ChatArrumado,
  deTarefa?: { readonly tarefa: TarefaId; readonly url?: string },
): ChatId | null {
  if (janela === null) return null;
  const c = salvo === undefined ? mesa.adicionar(ia) : mesa.restaurar(salvo);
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
    esconderBoletim: null,
    marcasEscondidas: new Set(),
    tarefa: deTarefa?.tarefa ?? null,
    teste: [],
    anexo: null,
    modelos: null,
    modelo: null,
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
  // Clicar dentro de um chat de trás traz ele pra frente, como numa janela do sistema. Na memória única,
  // o clique também anexa o que falta (o teste dos adaptadores foca o chat sozinho: aí não conta).
  wc.on('focus', () => {
    trazerPraFrente(c.id);
    if (!testando && !mexendoNoModelo.has(c.id)) void nucleo.chatFocado(c.id).then((r) => avisarDoAnexo(c.id, r));
  });
  try {
    const adaptador = criarAdaptador(ia, new PaginaElectron(wc));
    v.fonte = { adaptador };
    v.doSite = adaptador;
    const esconder = new EscondedorDeBoletim(new PaginaElectron(wc), SITES_WEB[ia].resposta);
    v.esconderBoletim = esconder;
    // O mundo isolado some a cada carga de documento: reinstala em todo dom-ready.
    wc.on(
      'dom-ready',
      () => void esconder.instalar().catch((e: unknown) => log(c.id, 'esconder boletim falhou:', mensagemDe(e))),
    );
    void nucleo.abrirChat(c.id, v.rotulo, adaptador).then((r) => avisarSeErro(r));
  } catch (e) {
    v.fonte = { erro: mensagemDe(e) };
    log(c.id, 'sem adaptador:', v.fonte.erro);
  }

  janela.contentView.addChildView(caixa);
  aplicarQuadro(c.id);
  const url = BLANK ? 'about:blank' : (deTarefa?.url ?? urlDoSite(ia));
  void wc.loadURL(url).catch((e: unknown) => log(c.id, 'loadURL falhou:', String(e)));
  log(c.id, 'aberto em', JSON.stringify(c.quadro));
  enviarEstado();
  return c.id;
}

function fecharChat(id: ChatId): void {
  const v = vivos.get(id);
  if (janela === null || v === undefined) return;
  vivos.delete(id);
  mesa.remover(id);
  if (ligandoDe === id) ligandoDe = null;
  void nucleo.fecharChat(id).then((r) => avisarSeErro(r));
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
  painel?.setBounds({
    x: Math.max(0, width - LARGURA_PAINEL),
    y: ALTURA_BARRA,
    width: Math.min(LARGURA_PAINEL, width),
    height: Math.max(0, height - ALTURA_BARRA - alturaDeBaixo()),
  });
  mesa.mudarArea(areaDaMesa());
  for (const id of vivos.keys()) aplicarQuadro(id);
}

function mostrarPainel(abrir: boolean, aba?: AbaDoPainel): void {
  if (janela === null || painel === null) return;
  painelAberto = abrir;
  if (aba !== undefined) abaDoPainel = aba;
  painel.setVisible(abrir);
  if (abrir) janela.contentView.addChildView(painel);
  enviarEstado();
}

function avisar(mensagem: string): void {
  aviso = mensagem;
  log('AVISO', mensagem);
  if (limparAviso !== null) clearTimeout(limparAviso);
  limparAviso = setTimeout(() => {
    aviso = null;
    enviarEstado();
  }, TEMPO_DO_AVISO_MS);
  enviarEstado();
}

function avisarSeErro(r: Resultado<unknown>): void {
  if (!r.ok) avisar(r.erro);
}

/**
 * Memória única: conta o que foi anexado (nunca enviado) ou por que não deu. Quando o Vitin pediu (o
 * histórico inteiro), "nada a anexar" também vira aviso.
 */
function avisarDoAnexo(id: ChatId, r: Resultado<AnexoDaMemoria>, pedido = false): void {
  if (!r.ok) {
    avisar(r.erro);
    return;
  }
  const { trocas, tokens } = r.valor;
  if (trocas === 0) {
    if (pedido) avisar('A memória deste grupo ainda não tem nenhuma troca guardada.');
    return;
  }
  const rotulo = vivos.get(id)?.rotulo ?? id;
  avisar(
    `Memória anexada em ${rotulo}: ${trocas} troca${trocas === 1 ? '' : 's'}, ~${tokens} tokens. Não foi enviada: vai junto com a sua próxima mensagem.`,
  );
}

/** Compartilha a leitura periódica e manual para não ler a mesma resposta em paralelo. */
function lerCoordenadorUmaVez(): Promise<readonly string[]> {
  if (leituraDoCoordenador !== null) return leituraDoCoordenador;
  let emAndamento: Promise<readonly string[]>;
  emAndamento = nucleo.coordenacao
    .varrerCoordenador()
    .then((recados) => {
      for (const recado of recados) avisar(recado);
      return recados;
    })
    .finally(() => {
      if (leituraDoCoordenador === emAndamento) leituraDoCoordenador = null;
    });
  leituraDoCoordenador = emAndamento;
  return emAndamento;
}

async function lerCoordenadorAgora(manual = false): Promise<void> {
  if (testando) {
    if (manual) avisar('A leitura do coordenador fica pausada durante um teste.');
    return;
  }
  if (manual && nucleo.coordenacao.coordenador() === null) {
    avisar('Passe o crachá para um chat antes de ler o coordenador.');
    return;
  }
  try {
    const recados = await lerCoordenadorUmaVez();
    if (manual && recados.length === 0) avisar('Leitura concluída. A fila de Aprovação está atualizada.');
  } catch (e) {
    log('leitura do coordenador falhou:', mensagemDe(e));
    if (manual) avisar(`Não consegui ler o coordenador: ${mensagemDe(e)}`);
  }
}

/**
 * Lê o coordenador primeiro e, depois, os mestres e a memória única; uma varredura de cada vez.
 * Durante um teste a memória não olha: o texto do teste não é conversa do Vitin.
 */
async function varrer(): Promise<void> {
  if (varrendo) return;
  varrendo = true;
  try {
    if (!testando) {
      // O coordenador é lido primeiro, sem esperar os outros mestres terminarem a varredura.
      // Um bloco fechado vai pra Aprovação mesmo que a IA ainda esteja gerando.
      await lerCoordenadorAgora();
    }
    await nucleo.varrerMestres();
    if (!testando) {
      const antes = nucleo.trocasGuardadas();
      for (const a of await nucleo.varrerMemoria()) avisarDoAnexo(a.chat, a.resultado);
      const depois = nucleo.trocasGuardadas();
      // Só contagens: o texto da conversa nunca vai pro log.
      if (depois !== antes)
        log(`MEMÓRIA: ${depois} troca(s) guardada(s), ${nucleo.trocasSemPergunta()} sem a sua mensagem`);
    }
  } catch (e) {
    log('varredura falhou:', mensagemDe(e));
  } finally {
    varrendo = false;
  }
}

// ---------- tarefas e coordenador (v2) ----------

/** Chat de tarefa, o coordenador e quem vai receber o crachá ficam fora das linhas. */
const foraDasLinhas = (id: ChatId): boolean => vivos.get(id)?.tarefa != null || nucleo.coordenacao.foraDasLinhas(id);

/**
 * Uma passada pelas tarefas: o vigia lê os chats abertos, os chats que esperavam a IA parar fecham, e a fila
 * chama quem cabe nas vagas. Uma passada de cada vez.
 */
async function olharTarefas(): Promise<void> {
  if (olhandoTarefas || testando) return;
  olhandoTarefas = true;
  try {
    const p = await nucleo.coordenacao.olhar();
    for (const e of p.olhada.erros) log(`tarefa ${e.tarefa}: leitura falhou (${e.erro})`);
    for (const m of p.olhada.mudancas) log(`tarefa ${m.tarefa}: ${m.de} -> ${m.para}`);
    for (const chat of p.fechar) fecharChat(chat);
    for (const recado of p.recados) avisar(recado);
    comecarDaFila();
    if (p.olhada.mudancas.length > 0 || p.fechar.length > 0) enviarEstado();
  } catch (e) {
    log('olhar as tarefas falhou:', mensagemDe(e));
  } finally {
    olhandoTarefas = false;
  }
}

/** Abre o chat de cada tarefa que a fila chamou (vaga livre). */
function comecarDaFila(): void {
  for (const t of nucleo.coordenacao.chamarDaFila()) void comecarTarefa(t);
}

/** A caixa do site apareceu (a página carregou e está logada). */
async function saudavel(v: ChatVivo): Promise<boolean> {
  if (!v.carregou || v.doSite === null) return false;
  try {
    return (await comTempoLimite(v.doSite.checarSaude(), relogioReal, 4000, `saude(${v.id})`)).ok;
  } catch {
    return false;
  }
}

/**
 * Começa uma tarefa: chat novo na IA dela, escolhe o modelo e, no Gemini, o nível de raciocínio. O núcleo só
 * envia depois de confirmar as escolhas pedidas; se não confirmar, deixa o pedido na caixa para o Vitin.
 */
async function comecarTarefa(t: Tarefa): Promise<void> {
  const titulo = tituloDaTarefa(t.pedidoInicial);
  const chat = abrirChat(t.ia, undefined, { tarefa: t.id });
  const v = chat === null ? undefined : vivos.get(chat);
  if (chat === null || v === undefined) {
    nucleo.coordenacao.desistir(t.id);
    return;
  }
  log(`tarefa ${t.id}: abrindo em ${chat}`);
  const pronto = await ate(() => saudavel(v), TEMPO_PRA_ABRIR_TAREFA_MS);
  if (!vivos.has(chat)) {
    nucleo.coordenacao.desistir(t.id);
    return;
  }
  if (!pronto) {
    const luz = semaforo.luz(chat);
    const login = luz.faltando.includes('login') ? ' Parece que o login caiu: entre no site num chat da mesa.' : '';
    avisar(
      `Não consegui abrir a tarefa "${titulo}" no ${NOME[t.ia]}: o site não ficou pronto.${login} Ela volta pra fila e a janela tenta de novo daqui a pouco.`,
    );
    nucleo.coordenacao.desistir(t.id);
    fecharChat(chat);
    return;
  }
  let enviar = true;
  let configuracaoFalhou: 'modelo' | 'forca' | null = null;
  if (t.modelo !== '' && v.doSite !== null) {
    mexendoNoModelo.add(chat);
    try {
      const r = await comTempoLimite(v.doSite.escolherModelo(t.modelo), relogioReal, 20_000, `escolherModelo(${chat})`);
      enviar = r.confirmado;
      if (!enviar) configuracaoFalhou = 'modelo';
    } catch (e) {
      log(`tarefa ${t.id}: não consegui escolher o modelo: ${mensagemDe(e)}`);
      enviar = false;
      configuracaoFalhou = 'modelo';
    } finally {
      mexendoNoModelo.delete(chat);
    }
  }
  if (enviar && t.ia === 'gemini' && t.forca !== '' && v.doSite !== null) {
    mexendoNoModelo.add(chat);
    try {
      const r = await comTempoLimite(v.doSite.escolherForca(t.forca), relogioReal, 20_000, `escolherForca(${chat})`);
      enviar = r.confirmado;
      if (!enviar) configuracaoFalhou = 'forca';
    } catch (e) {
      log(`tarefa ${t.id}: não consegui escolher a força: ${mensagemDe(e)}`);
      enviar = false;
      configuracaoFalhou = 'forca';
    } finally {
      mexendoNoModelo.delete(chat);
    }
  }
  const r = await nucleo.coordenacao.comecar(t.id, chat, { enviar });
  if (!r.ok) {
    avisar(`${r.erro} A tarefa volta pra fila.`);
    fecharChat(chat);
    return;
  }
  const forcaNaoAplicada =
    t.ia !== 'gemini' && t.forca !== ''
      ? ` A janela ainda não aplica a força (${t.forca}) nesta IA; confira no site.`
      : '';
  if (enviar) {
    avisar(`Tarefa "${titulo}" começou em ${v.rotulo}.${forcaNaoAplicada}`);
  } else {
    const nome = configuracaoFalhou === 'forca' ? `o nível de raciocínio "${t.forca}"` : `o modelo "${t.modelo}"`;
    avisar(
      `Tarefa "${titulo}" aberta em ${v.rotulo}, mas não consegui confirmar ${nome}: o pedido está escrito na caixa, sem enviar. Confira a configuração no site e envie.`,
    );
  }
  enviarEstado();
}

/** Abre (ou traz pra frente) o chat da tarefa, na conversa dela. */
function abrirChatDaTarefa(id: TarefaId): Resultado<void> {
  const ok: Resultado<void> = { ok: true, valor: undefined };
  const aberto = nucleo.coordenacao.chatDe(id);
  if (aberto !== null) {
    const v = vivos.get(aberto);
    if (v !== undefined) executarAcaoDoChat(v, 'mostrar');
    trazerPraFrente(aberto);
    return ok;
  }
  const t = nucleo.coordenacao.tarefas.pegar(id);
  if (t === undefined) return { ok: false, erro: 'Essa tarefa não existe.' };
  if (t.estado === 'na-fila')
    return { ok: false, erro: 'A tarefa ainda está na fila: ela abre sozinha quando começar.' };
  const url = t.endereco === null ? null : enderecoDaConversa(t.ia, t.endereco);
  if (url === null) return { ok: false, erro: 'A janela ainda não viu o endereço da conversa desta tarefa.' };
  const chat = abrirChat(t.ia, undefined, { tarefa: id, url });
  if (chat === null) return { ok: false, erro: 'A janela não está aberta.' };
  const r = nucleo.coordenacao.chatAbriu(id, chat);
  if (!r.ok) {
    fecharChat(chat);
    return r;
  }
  return ok;
}

/** Fecha o chat da tarefa (libera RAM). Gerando, só fecha quando a IA parar. */
function fecharChatDaTarefa(id: TarefaId): Resultado<void> {
  const r = nucleo.coordenacao.pedirFechar(id);
  if (!r.ok) return r;
  const chat = nucleo.coordenacao.chatDe(id);
  if (r.valor === 'agora' && chat !== null) setImmediate(() => fecharChat(chat));
  if (r.valor === 'quando-parar')
    avisar('A IA desta tarefa ainda está gerando (ou falta o boletim chegar): o chat fecha sozinho quando ela parar.');
  return { ok: true, valor: undefined };
}

/** Manda cada chat esconder os blocos de boletim que a janela pediu pra ele (só as marcas que ainda não mandou). */
function sincronizarEsconder(): void {
  for (const v of vivos.values()) {
    const esconder = v.esconderBoletim;
    if (esconder === null) continue;
    for (const marca of nucleo.coordenacao.marcasParaEsconder(v.id)) {
      if (v.marcasEscondidas.has(marca)) continue;
      v.marcasEscondidas.add(marca);
      void esconder.registrar(marca).catch((e: unknown) => log(v.id, 'esconder boletim falhou:', mensagemDe(e)));
    }
  }
}

function executarDeTarefas(c: ComandoDeTarefas): Resultado<void> {
  const feito: Resultado<void> = { ok: true, valor: undefined };
  const coord = nucleo.coordenacao;
  switch (c.tipo) {
    case 'criar': {
      const r = coord.criarTarefa({ ia: c.ia, modelo: c.modelo, forca: c.forca, pedido: c.pedido });
      if (!r.ok) return r;
      comecarDaFila();
      if (r.valor.estado === 'na-fila' && !coord.fila.estaComecando(r.valor.id))
        avisar(`Tarefa criada na fila: já tem ${coord.fila.limite} rodando. Ela abre sozinha quando uma parar.`);
      return feito;
    }
    case 'abrir-chat':
      return abrirChatDaTarefa(c.id);
    case 'fechar-chat':
      return fecharChatDaTarefa(c.id);
    case 'marcar-pronta': {
      const r = coord.marcarPronta(c.id);
      if (!r.ok) return r;
      avisar(r.valor);
      return feito;
    }
    case 'pedir-boletim': {
      const r = coord.pedirBoletim(c.id);
      if (!r.ok) return r;
      avisar('Pedido de boletim na Aprovação: aprove, e a janela manda pra IA da tarefa.');
      return feito;
    }
    case 'definir-objetivo':
      return coord.definirObjetivo(c.texto);
    case 'passar-cracha': {
      if (!vivos.has(c.chat)) return { ok: false, erro: 'Esse chat não está aberto.' };
      if (vivos.get(c.chat)?.tarefa != null) return { ok: false, erro: 'Chat de tarefa não pode ser o coordenador.' };
      const r = coord.passarCracha(c.chat);
      if (!r.ok) return r;
      avisar(r.valor);
      return feito;
    }
    case 'atualizar-coordenador': {
      const r = coord.atualizarCoordenador();
      if (!r.ok) return r;
      avisar(r.valor);
      return feito;
    }
    default:
      return c satisfies never;
  }
}

/** Os avisos de uma tarefa: o semáforo do chat dela (login, elemento do site) e o boletim que não veio. */
function avisosDaTarefa(id: TarefaId): AvisoDaTarefa[] {
  const avisos: AvisoDaTarefa[] = [];
  const chat = nucleo.coordenacao.chatDe(id);
  const luz = chat === null ? null : semaforo.luz(chat);
  if (luz?.cor === 'vermelha') {
    if (luz.faltando.includes('login')) avisos.push({ tipo: 'login', detalhe: null });
    const resto = luz.faltando.filter((f) => f !== 'login');
    if (resto.length > 0) avisos.push({ tipo: 'adaptador', detalhe: resto.join(', ') });
  }
  const ausente = nucleo.coordenacao.boletimAusente(id);
  if (ausente !== null) avisos.push({ tipo: 'boletim-ausente', detalhe: ausente });
  return avisos;
}

function coordenadorNaTela(): CoordenadorNaTela {
  const coord = nucleo.coordenacao;
  const s = coord.situacaoDoCoordenador();
  const ultimo = s.boletins.at(-1);
  const decisoes = nucleo.decisoes();
  const nomeDe = (id: ChatId | null): string | null => (id === null ? null : nucleo.nome(id));
  return {
    chat: s.chat === null ? null : { id: s.chat, rotulo: nucleo.nome(s.chat), ia: vivos.get(s.chat)?.ia ?? 'claude' },
    objetivo: s.objetivo,
    limiteDoObjetivo: LIMITE_DO_OBJETIVO,
    limiteDoCampo: LIMITE_POR_CAMPO_DO_COORDENADOR,
    ultimoBoletim:
      ultimo === undefined
        ? null
        : { numero: ultimo.numero, feitoEm: ultimo.feitoEm, por: ultimo.por, coordenador: { ...ultimo.coordenador } },
    troca: s.troca === null ? null : { de: nomeDe(s.troca.de), para: nucleo.nome(s.troca.para), fase: s.troca.fase },
    temNovidade: s.temNovidade,
    candidatos: [...vivos.values()]
      .filter(
        (v) =>
          v.tarefa === null &&
          coord.tarefaDoChat(v.id) === null &&
          v.id !== s.chat &&
          !nucleo.foto().linhas.some((l) => l.a === v.id || l.b === v.id),
      )
      .map((v) => ({ id: v.id, rotulo: v.rotulo })),
    registro: decisoes
      .slice(-DECISOES_NA_TELA)
      .reverse()
      .map((d) => ({ numero: d.numero, em: d.em, decisao: d.decisao, oQue: d.oQue })),
    decisoes: decisoes.length,
  };
}

/** A aba Tarefas: as tarefas do núcleo, a fila, o que dá pra escolher na criação e o coordenador. */
function tarefasNaTela(): TarefasNaTela {
  const coord = nucleo.coordenacao;
  const todas = coord.tarefas.todas();
  const posicoes = coord.fila.posicoes(todas);
  return {
    agora: Date.now(),
    limite: coord.fila.limite,
    limiteDoCampo: LIMITE_POR_CAMPO,
    // Os modelos que a janela já leu do seletor de algum chat da IA; vazio = ainda não leu (a tela pede pra digitar).
    opcoes: SITES.map((s) => ({
      ia: s.ia,
      nome: s.nome,
      modelos: [...new Set([...vivos.values()].filter((v) => v.ia === s.ia).flatMap((v) => v.modelo?.opcoes ?? []))],
      forcas: [],
    })),
    tarefas: todas.map((t) =>
      tarefaNaTela(t, coord.tarefas.boletins(t.id), {
        posicaoNaFila: posicoes.get(t.id) ?? null,
        avisos: avisosDaTarefa(t.id),
        cortados: coord.cortados(t.id),
        boletimPedido: coord.boletimPendente(t.id),
        fechaQuandoParar: coord.vaiFecharQuandoParar(t.id),
      }),
    ),
    erro: null,
    coordenador: coordenadorNaTela(),
  };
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
    // O que o teste deixou na tela não é troca do Vitin: a memória única recomeça a olhar dali.
    nucleo.ignorarTelaAtual();
    log('TESTE dos adaptadores terminou');
    enviarEstado();
  }
}

// ---------- teste do anexo ----------

/** Não envia nada: em cada chat, abre conversa nova e tenta anexar um arquivo de teste na caixa. */
async function testarAnexos(): Promise<void> {
  if (testando) return;
  testando = true;
  enviarEstado();
  log(`ANEXO: teste começou (não envia nada; ${vivos.size} chats abertos)`);
  const resumo: string[] = [];
  try {
    // Um chat de cada vez, como no teste dos adaptadores.
    for (const v of [...vivos.values()]) {
      if (!vivos.has(v.id) || v.doSite === null) continue;
      const teste = arquivoDeTeste(randomBytes(3).toString('hex'));
      log(`ANEXO ${v.id}: arquivo ${teste.arquivo.nome}`);
      const r = await testarAnexo(v.doSite, teste, relogioReal, (linha) => log(`ANEXO ${v.id} ${linha}`));
      log(`ANEXO ${v.id}: ${r.jeito === null ? 'NENHUM' : r.jeito} - ${r.detalhe}`);
      v.anexo = r.jeito ?? 'nenhum jeito';
      resumo.push(`${v.rotulo}: ${r.jeito ?? 'nenhum'}`);
    }
  } finally {
    testando = false;
    nucleo.ignorarTelaAtual();
    log('ANEXO: teste terminou');
    avisar(`Teste do anexo: ${resumo.length === 0 ? 'nenhum chat testado' : resumo.join(', ')}`);
  }
}

// ---------- chat completo (ler a conversa inteira e copiar) ----------

const plural = (n: number, palavra: string): string => `${n} ${palavra}${n === 1 ? '' : 's'}`;

/**
 * Chat completo: lê a conversa inteira do chat (a página rola sozinha) e já copia pra área de
 * transferência, pra colar onde quiser. Em memória única, também guarda na memória do grupo. No log, só
 * contagens. A área de transferência é do sistema: qualquer programa aberto pode ler o que está nela.
 */
async function lerChatCompleto(v: ChatVivo): Promise<void> {
  if (lendoConversa.has(v.id)) return;
  lendoConversa.add(v.id);
  avisar(`Lendo o chat completo de ${v.rotulo}: a página vai rolar até o começo e voltar. Não mexa nela até terminar.`);
  try {
    const r = await nucleo.lerChatCompleto(v.id);
    log(`CONVERSA ${v.id} ${JSON.stringify(v.doSite?.ultimaColheita() ?? null)}`);
    if (!r.ok) {
      avisar(r.erro);
      return;
    }
    const { trocas, texto, novasNaMemoria } = r.valor;
    log(
      `CONVERSA ${v.id}: ${trocas} troca(s) lida(s)${novasNaMemoria === null ? '' : `, ${novasNaMemoria} nova(s) na memória`}`,
    );
    if (trocas === 0) {
      avisar(`Não achei nenhuma troca no chat de ${v.rotulo}.`);
      return;
    }
    clipboard.writeText(texto);
    const memoria =
      novasNaMemoria === null
        ? ''
        : ` Na memória do grupo: ${plural(novasNaMemoria, 'troca nova')}; clique nos outros chats pra levar.`;
    avisar(`Chat completo de ${v.rotulo} copiado (${plural(trocas, 'troca')}): cole com Ctrl+V onde quiser.${memoria}`);
  } finally {
    lendoConversa.delete(v.id);
    enviarEstado();
  }
}

/** Copia de novo o último chat completo lido, sem ler a conversa outra vez. */
function copiarDeNovo(v: ChatVivo): void {
  const u = nucleo.ultimoChatCompleto(v.id);
  if (u === null) {
    avisar(`Ainda não li o chat completo de ${v.rotulo}: use "chat completo" primeiro.`);
    return;
  }
  clipboard.writeText(u.texto);
  avisar(`Copiado de novo: chat completo de ${v.rotulo} (${plural(u.trocas, 'troca')}). Cole com Ctrl+V.`);
}

/** Copia o texto que a memória do grupo tem guardado (o mesmo do "receber memória inteira"). */
function copiarMemoria(chat: ChatId): void {
  const m = nucleo.memoriaDoGrupo(chat);
  if (m === null || m.trocas === 0) {
    avisar('A memória deste grupo ainda não tem nenhuma troca guardada.');
    return;
  }
  clipboard.writeText(m.texto);
  avisar(`Memória do grupo copiada (${plural(m.trocas, 'troca')}). Cole com Ctrl+V.`);
}

// ---------- o modelo de cada chat ----------

/**
 * Lê as opções do seletor de modelo (nome = null) ou escolhe uma (nome). A janela abre o seletor com um
 * clique de verdade e fecha com Esc; nunca envia nada.
 */
async function mexerNoModelo(v: ChatVivo, nome: string | null): Promise<void> {
  const doSite = v.doSite;
  if (doSite === null || mexendoNoModelo.has(v.id)) return;
  mexendoNoModelo.add(v.id);
  enviarEstado();
  try {
    if (nome === null) {
      v.modelo = await comTempoLimite(doSite.lerModelos(), relogioReal, 15_000, `lerModelos(${v.id})`);
      const { atual, botao, opcoes } = v.modelo;
      avisar(
        `Modelos de ${v.rotulo}: ${opcoes.length} ${opcoes.length === 1 ? 'opção' : 'opções'}; agora: ${atual ?? botao}.`,
      );
    } else {
      const r = await comTempoLimite(doSite.escolherModelo(nome), relogioReal, 20_000, `escolherModelo(${v.id})`);
      if (v.modelo !== null) v.modelo = { ...v.modelo, botao: r.botao, atual: r.confirmado ? nome : v.modelo.atual };
      log(
        `MODELO ${v.id}: escolhido ${JSON.stringify(nome)}; confirmado: ${r.confirmado}; o seletor mostra ${JSON.stringify(r.botao)}`,
      );
      avisar(
        r.confirmado
          ? `${v.rotulo} agora: ${nome}.`
          : `Cliquei em "${nome}" em ${v.rotulo}, mas não consegui confirmar a troca: confira no site.`,
      );
    }
  } catch (e) {
    avisar(`Não consegui ${nome === null ? 'ler os modelos' : `escolher "${nome}"`} em ${v.rotulo}: ${mensagemDe(e)}`);
  } finally {
    mexendoNoModelo.delete(v.id);
    enviarEstado();
  }
}

// ---------- medição do seletor de modelo ----------

/**
 * Em cada chat: acha o botão do seletor de modelo, clica (clique de verdade), lê as opções e fecha com Esc.
 * Não envia nada. No log, MODELOS <chat> {...}: é com isso que a escolha de modelo vai ser construída.
 */
async function medirModelos(): Promise<void> {
  if (testando) return;
  testando = true;
  enviarEstado();
  log(`MODELOS: medição começou (não envia nada; ${vivos.size} chats abertos)`);
  const resumo: string[] = [];
  try {
    for (const v of [...vivos.values()]) {
      if (!vivos.has(v.id) || v.doSite === null) continue;
      try {
        const m = await comTempoLimite(
          v.doSite.medirSeletorDeModelo(),
          relogioReal,
          15_000,
          `medirSeletorDeModelo(${v.id})`,
        );
        log(`MODELOS ${v.id} ${JSON.stringify(m)}`);
        const n = m.opcoes.length;
        v.modelos =
          m.clicado === null
            ? 'seletor não achado'
            : `${n} ${n === 1 ? 'opção' : 'opções'}${m.fechou === false ? ', menu não fechou' : ''}`;
      } catch (e) {
        log(`MODELOS ${v.id} falhou: ${mensagemDe(e)}`);
        v.modelos = 'falhou';
      }
      resumo.push(`${v.rotulo}: ${v.modelos}`);
    }
  } finally {
    testando = false;
    log('MODELOS: medição terminou');
    avisar(`Medição dos modelos: ${resumo.length === 0 ? 'nenhum chat' : resumo.join(', ')}`);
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

// ---------- a arrumação lembrada entre uma abertura e outra ----------

const ARQUIVO_DA_ARRUMACAO = (): string => join(app.getPath('userData'), 'arrumacao.json');
/** Enquanto reabre a arrumação salva, nada é salvo (senão o arquivo seria reescrito pela metade). */
let restaurando = true;
/** O Vitin pediu pra esquecer: nesta sessão não salva mais (a próxima abre com a arrumação de partida). */
let esquecida = false;
let salvarDepois: ReturnType<typeof setTimeout> | null = null;

function lerArrumacaoSalva(): Arrumacao | null {
  let texto: string;
  try {
    texto = readFileSync(ARQUIVO_DA_ARRUMACAO(), 'utf8');
  } catch {
    return null; // primeira vez: não tem arquivo
  }
  const a = lerArrumacao(texto);
  if (a === null) log('arrumação salva ignorada: o arquivo não está no formato (abre a de partida)');
  return a;
}

function arrumacaoDeAgora(): Arrumacao | null {
  if (janela === null) return null;
  const normal = janela.getNormalBounds();
  const foto = nucleo.foto();
  return {
    versao: VERSAO_DA_ARRUMACAO,
    janela: { width: normal.width, height: normal.height, maximizada: janela.isMaximized() },
    // Chat de tarefa não volta como chat comum: as tarefas ficam só na memória (fechar a janela apaga).
    chats: mesa.arrumacao().filter((c) => vivos.get(`${c.ia}-${c.numero}`)?.tarefa == null),
    linhas: foto.linhas.map((l) => ({ a: l.a, b: l.b, estado: l.estado })),
    memoriaUnica: foto.grupos
      .filter((g) => g.modo === 'memoria-unica')
      .map((g) => g.chats[0] ?? '')
      .filter((id) => id !== ''),
  };
}

/** Grava já (escreve num arquivo ao lado e troca, pra nunca deixar o arquivo pela metade). */
function salvarAgora(): void {
  if (salvarDepois !== null) clearTimeout(salvarDepois);
  salvarDepois = null;
  if (SMOKE || restaurando || esquecida) return;
  const a = arrumacaoDeAgora();
  if (a === null) return;
  try {
    const temporario = `${ARQUIVO_DA_ARRUMACAO()}.novo`;
    writeFileSync(temporario, escreverArrumacao(a));
    renameSync(temporario, ARQUIVO_DA_ARRUMACAO());
  } catch (e) {
    log('não consegui salvar a arrumação:', mensagemDe(e));
  }
}

/** Salva daqui a pouco: várias mudanças seguidas (arrastar, abrir três chats) viram uma gravação só. */
function agendarSalvar(): void {
  if (SMOKE || restaurando || esquecida) return;
  if (salvarDepois !== null) clearTimeout(salvarDepois);
  salvarDepois = setTimeout(salvarAgora, 500);
}

/** Reabre os chats, as linhas e os grupos em memória única como estavam. O crachá e a memória não voltam. */
async function restaurarArrumacao(a: Arrumacao): Promise<void> {
  const novoId = new Map<ChatId, ChatId>();
  // Abre numa ordem estável (é a ordem das fichas na barra) e depois empilha como estava (o último na frente).
  const naBarra = [...a.chats].sort((x, y) => IAS.indexOf(x.ia) - IAS.indexOf(y.ia) || x.numero - y.numero);
  for (const c of naBarra) {
    const id = abrirChat(c.ia, c);
    if (id !== null) novoId.set(`${c.ia}-${c.numero}`, id);
  }
  for (const c of a.chats) {
    const id = novoId.get(`${c.ia}-${c.numero}`);
    if (id === undefined) continue;
    mesa.trazerPraFrente(id);
    empilharNoTopo(id);
  }
  const qual = (id: ChatId): ChatId => novoId.get(id) ?? id;
  for (const l of a.linhas) {
    const r = await nucleo.ligar(qual(l.a), qual(l.b));
    if (r.ok && l.estado === 'pausada') await nucleo.pausarLinha(qual(l.a), qual(l.b));
  }
  for (const id of a.memoriaUnica) await nucleo.mudarModoDoGrupo(qual(id), 'memoria-unica');
  restaurando = false;
  log(`arrumação reaberta: ${a.chats.length} chat(s), ${a.linhas.length} linha(s)`);
  enviarEstado();
}

/** Esquece a arrumação salva: a próxima abertura volta pra de partida. */
function esquecerArrumacao(): void {
  esquecida = true;
  if (salvarDepois !== null) clearTimeout(salvarDepois);
  try {
    rmSync(ARQUIVO_DA_ARRUMACAO(), { force: true });
    avisar('Arrumação esquecida: na próxima abertura, a janela volta pra um chat de cada IA.');
  } catch (e) {
    avisar(`Não consegui apagar a arrumação salva: ${mensagemDe(e)}`);
  }
}

/** Maximiza (ocupa a mesa toda) ou restaura o chat. */
function maximizarChat(id: ChatId): void {
  const v = vivos.get(id);
  if (v === undefined) return;
  if (!(mesa.pegar(id)?.visivel ?? false)) mesa.mostrar(id);
  if (!mesa.maximizar(id)) return;
  aplicarQuadro(id);
  empilharNoTopo(id);
  enviarEstado();
}

// ---------- estado e IPC ----------

const ehMestre = (id: ChatId): boolean => nucleo.foto().grupos.some((g) => g.mestre === id);

/** A cor do grupo do chat, ou null se ele não está em grupo. */
const corDoGrupo = (id: ChatId): { readonly nome: string; readonly hex: string } | null => {
  const k = coresAtuais.get(id);
  return k === undefined ? null : (CORES_DOS_GRUPOS[k] ?? null);
};

function atualizarCores(): void {
  coresAtuais = coresDosGrupos(
    nucleo.foto().grupos.map((g) => g.chats),
    coresAtuais,
  );
}

/** O quadro do chat, se ele está aberto e visível (escondido não tem onde encostar o cabo). */
function quadroVisivel(id: ChatId): Retangulo | null {
  const c = mesa.pegar(id);
  return c !== undefined && c.visivel ? c.quadro : null;
}

function estadoDaMesa(): EstadoDaMesa {
  const frente = mesa.daFrente();
  return {
    alturaBarra: ALTURA_BARRA,
    ias: SITES.map((s) => ({ ia: s.ia, nome: s.nome })),
    chats: [...vivos.values()].map((v) => {
      const c = mesa.pegar(v.id);
      return {
        id: v.id,
        ia: v.ia,
        rotulo: v.rotulo,
        visivel: c?.visivel ?? false,
        frente: frente === v.id,
        mestre: ehMestre(v.id),
        quadro: c?.quadro ?? { x: 0, y: 0, width: 0, height: 0 },
        luz: semaforo.luz(v.id),
        cor: corDoGrupo(v.id)?.hex ?? null,
      };
    }),
    linhas: nucleo.foto().linhas.map((l) => {
      const qa = quadroVisivel(l.a);
      const qb = quadroVisivel(l.b);
      const p = qa !== null && qb !== null ? pontasDaLinha(qa, qb) : null;
      return {
        a: l.a,
        b: l.b,
        estado: l.estado,
        cor: corDoGrupo(l.a)?.hex ?? '#f08a3c',
        pontas:
          p === null ? null : { a: { lado: p.a.lado, x: p.a.x, y: p.a.y }, b: { lado: p.b.lado, x: p.b.x, y: p.b.y } },
      };
    }),
    pendentes: nucleo.pendentes().length,
    painelAberto,
    aba: abaDoPainel,
    aviso,
    comparar: {
      ligado: comparando(),
      destinos: nucleo.destinatariosDoComparar().map((id) => nucleo.nome(id)),
      enviando: compararAgora.enviando,
      enviados: compararAgora.enviados,
      altura: ALTURA_COMPARAR,
    },
  };
}

function papelNaLigacao(id: ChatId): PapelNaLigacao {
  if (ligandoDe === null) return 'nenhum';
  if (ligandoDe === id) return 'origem';
  const de = ligandoDe;
  const jaLigado = nucleo.foto().linhas.some((l) => (l.a === de && l.b === id) || (l.a === id && l.b === de));
  return jaLigado ? 'ja-ligado' : 'pode-receber';
}

function estadoDaMoldura(v: ChatVivo): EstadoDaMoldura {
  return {
    rotulo: v.rotulo,
    ia: v.ia,
    frente: mesa.daFrente() === v.id,
    mestre: ehMestre(v.id),
    ligado: nucleo.foto().linhas.some((l) => l.a === v.id || l.b === v.id),
    memoria: nucleo.foto().grupos.some((g) => g.modo === 'memoria-unica' && g.chats.includes(v.id)),
    maximizado: mesa.pegar(v.id)?.maximizado ?? false,
    podePassarContexto: nucleo.podePassarContexto(v.id),
    temChatCompleto: nucleo.ultimoChatCompleto(v.id) !== null,
    grupo: grupoDaMoldura(v.id),
    plugues: pluguesDe(v.id),
    ligacao: papelNaLigacao(v.id),
    luz: semaforo.luz(v.id),
    alturaTitulo: ALTURA_TITULO,
    borda: BORDA,
  };
}

function grupoDaMoldura(id: ChatId): EstadoDaMoldura['grupo'] {
  const g = nucleo.foto().grupos.find((x) => x.chats.includes(id));
  const cor = corDoGrupo(id);
  return g === undefined || cor === null ? null : { cor: cor.hex, nome: cor.nome, modo: g.modo };
}

/** Os plugues do chat: a ponta de cada linha dele, na borda virada pro outro chat. */
function pluguesDe(id: ChatId): EstadoDaMoldura['plugues'] {
  const eu = quadroVisivel(id);
  if (eu === null) return [];
  return nucleo.foto().linhas.flatMap((l) => {
    if (l.a !== id && l.b !== id) return [];
    const outro = quadroVisivel(l.a === id ? l.b : l.a);
    if (outro === null) return [];
    const p = pontasDaLinha(eu, outro).a;
    return [{ lado: p.lado, pos: p.pos, cor: corDoGrupo(id)?.hex ?? '#f08a3c', pausada: l.estado === 'pausada' }];
  });
}

function memoriaNoPainel(chat: ChatId): { trocas: number; texto: string } | null {
  const m = nucleo.memoriaDoGrupo(chat);
  if (m === null || m.texto.length <= LIMITE_DO_TEXTO_DA_MEMORIA) return m;
  return {
    trocas: m.trocas,
    texto: `(… o começo foi cortado aqui; o histórico inteiro leva tudo)\n${m.texto.slice(-LIMITE_DO_TEXTO_DA_MEMORIA)}`,
  };
}

function chatNoPainel(v: ChatVivo): ChatNoPainel {
  const foto = nucleo.foto();
  const c = mesa.pegar(v.id);
  const grupo = foto.grupos.find((g) => g.chats.includes(v.id));
  const mestre = grupo?.mestre === v.id;
  const memoria = grupo?.modo === 'memoria-unica';
  const ligadoDireto = (outro: ChatId): boolean =>
    foto.linhas.some((l) => (l.a === v.id && l.b === outro) || (l.a === outro && l.b === v.id));
  return {
    id: v.id,
    ia: v.ia,
    rotulo: v.rotulo,
    cor: corDoGrupo(v.id)?.hex ?? null,
    luz: semaforo.luz(v.id),
    visivel: c?.visivel ?? false,
    maximizado: c?.maximizado ?? false,
    frente: mesa.daFrente() === v.id,
    mestre,
    memoria,
    podeCracha: grupo !== undefined && !mestre && !memoria,
    podePassarContexto: nucleo.podePassarContexto(v.id),
    temChatCompleto: nucleo.ultimoChatCompleto(v.id) !== null,
    lendoChatCompleto: lendoConversa.has(v.id),
    modelo: v.modelo,
    mexendoNoModelo: mexendoNoModelo.has(v.id),
    // Chat de tarefa e o coordenador ficam fora das linhas (decidido pelo Vitin em 17/12).
    podeLigarCom: foraDasLinhas(v.id)
      ? []
      : [...vivos.values()]
          .filter((o) => o.id !== v.id && !ligadoDireto(o.id) && !foraDasLinhas(o.id))
          .map((o) => ({ id: o.id, rotulo: o.rotulo })),
  };
}

function estadoDoPainel(): EstadoDoPainel {
  const foto = nucleo.foto();
  const nome = (id: string | null): string | null => (id === null ? null : nucleo.nome(id));
  return {
    aba: abaDoPainel,
    ias: SITES.map((s) => ({ ia: s.ia, nome: s.nome })),
    chats: [...vivos.values()].map(chatNoPainel),
    pendentes: nucleo.pendentes().map((e) => ({
      id: e.id,
      tipo: e.tipo,
      destino: nucleo.nome(e.destino),
      origem: nome(e.origem),
      sobre: nome(e.sobre),
      texto: e.texto,
      tokens: e.tokensEstimados,
    })),
    linhas: foto.linhas.map((l) => ({
      a: l.a,
      b: l.b,
      estado: l.estado,
      nomeA: nucleo.nome(l.a),
      nomeB: nucleo.nome(l.b),
      cor: corDoGrupo(l.a)?.hex ?? '#f08a3c',
      pontas: null,
    })),
    grupos: foto.grupos.map((g) => ({
      chats: g.chats.map((c) => nucleo.nome(c)),
      mestre: nome(g.mestre),
      modo: g.modo,
      cor: corDoGrupo(g.chats[0] ?? '')?.hex ?? '#f08a3c',
      nomeDaCor: corDoGrupo(g.chats[0] ?? '')?.nome ?? '',
      chat: g.chats[0] ?? '',
      memoria: memoriaNoPainel(g.chats[0] ?? ''),
    })),
    aviso,
    tarefas: tarefasNaTela(),
    modoDaJanela: nucleo.foto().modo,
    destinosDoComparar: nucleo.destinatariosDoComparar().map((id) => nucleo.nome(id)),
    testando,
    podeTestar: vivos.size > 0,
    testes: [...vivos.values()]
      .filter((v) => v.teste.length > 0 || v.anexo !== null || v.modelos !== null)
      .map((v) => ({ rotulo: v.rotulo, passos: v.teste, anexo: v.anexo, modelos: v.modelos })),
  };
}

const pronta = (wc: WebContents | undefined): wc is WebContents =>
  wc !== undefined && !wc.isDestroyed() && !wc.isLoading();

/** Só a mesa: durante um arrasto ela redesenha as linhas; as molduras e o painel não mudam. */
function enviarEstadoDaMesa(): void {
  const wc = fundo?.webContents;
  if (pronta(wc)) wc.send(CANAL_ESTADO, estadoDaMesa());
}

function enviarEstado(): void {
  sincronizarEsconder();
  atualizarCores();
  agendarSalvar();
  enviarEstadoDaMesa();
  for (const v of vivos.values()) {
    if (pronta(v.moldura.webContents)) v.moldura.webContents.send(CANAL_MOLDURA_ESTADO, estadoDaMoldura(v));
  }
  const wcPainel = painel?.webContents;
  if (pronta(wcPainel)) wcPainel.send(CANAL_PAINEL_ESTADO, estadoDoPainel());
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

function remetenteDoPainel(ev: IpcMainInvokeEvent): boolean {
  const ok = painel !== null && remetenteValido(infoDo(ev, painel.webContents.id, URL_DO_PAINEL));
  if (!ok) log('IPC REJEITADO: remetente que não é o painel', ev.senderFrame?.url ?? '(sem quadro)');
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
    case 'adicionar-chat':
      abrirChat(c.ia);
      return;
    case 'abrir-painel':
      // Clicar no botão da aba que já está aberta fecha o painel; senão abre (ou troca) pra ela.
      if (painelAberto && abaDoPainel === c.aba) mostrarPainel(false);
      else mostrarPainel(true, c.aba);
      return;
    case 'modo-da-janela':
      void mudarModoDaJanela(c.modo);
      return;
    case 'comparar-enviar':
      void compararEnviar(c.texto);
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
      if (mesa.gesto(v.id, c.lados, c.dx, c.dy) !== null) {
        aplicarQuadro(v.id);
        enviarEstadoDaMesa();
        // Os plugues na borda acompanham o arrasto: o deste chat e os dos chats ligados a ele.
        for (const id of [
          v.id,
          ...nucleo.foto().linhas.flatMap((l) => (l.a === v.id ? [l.b] : l.b === v.id ? [l.a] : [])),
        ]) {
          const outro = vivos.get(id);
          if (outro !== undefined && pronta(outro.moldura.webContents))
            outro.moldura.webContents.send(CANAL_MOLDURA_ESTADO, estadoDaMoldura(outro));
        }
      }
      return;
    case 'gesto-fim':
      mesa.terminarGesto(v.id);
      log(v.id, 'quadro', JSON.stringify(mesa.pegar(v.id)?.quadro));
      // O arrasto pode ter restaurado um chat maximizado: a moldura precisa saber (e a arrumação muda).
      enviarEstado();
      return;
    case 'maximizar':
    case 'esconder':
    case 'fechar':
      executarAcaoDoChat(v, c.tipo);
      return;
    case 'ligar':
      ligandoDe = v.id;
      enviarEstado();
      return;
    case 'cancelar-ligar':
      ligandoDe = null;
      enviarEstado();
      return;
    case 'ligar-aqui': {
      const de = ligandoDe;
      if (de === null || de === v.id) return;
      ligandoDe = null;
      enviarEstado();
      ligarChats(de, v.id);
      return;
    }
    case 'cracha':
    case 'passar-contexto':
    case 'receber-memoria':
    case 'chat-completo':
    case 'copiar-de-novo':
      executarAcaoDoChat(v, c.tipo);
      return;
    case 'modo-do-grupo':
      void nucleo.mudarModoDoGrupo(v.id, c.modo).then(avisarSeErro);
      return;
    default:
      return c satisfies never;
  }
}

/** Uma ação num chat: a barra de título, o ⋯ e o Config chamam todos por aqui. */
function executarAcaoDoChat(v: ChatVivo, acao: AcaoDoChat): void {
  switch (acao) {
    case 'mostrar':
      if (!mesa.mostrar(v.id)) return;
      aplicarQuadro(v.id);
      empilharNoTopo(v.id);
      enviarEstado();
      return;
    case 'esconder':
      if (mesa.esconder(v.id)) {
        aplicarQuadro(v.id);
        log(v.id, 'escondido (continua gastando RAM)');
        enviarEstado();
      }
      return;
    case 'maximizar':
      maximizarChat(v.id);
      return;
    case 'fechar': {
      // Chat de tarefa gerando não fecha na hora: fecha quando a IA parar.
      const tarefa = nucleo.coordenacao.tarefaDoChat(v.id);
      if (tarefa !== null) {
        fecharChatDaTarefa(tarefa);
        return;
      }
      // Responde ao IPC antes de destruir a página (a da moldura, se foi ela que pediu).
      setImmediate(() => fecharChat(v.id));
      return;
    }
    case 'cracha':
      void nucleo.passarCracha(v.id).then(avisarSeErro);
      return;
    case 'passar-contexto':
      void nucleo
        .passarContexto(v.id)
        .then((r) =>
          avisar(
            r.ok ? `Pedido de contexto pra ${v.rotulo} na Aprovação: aprove, e o mestre escreve o contexto.` : r.erro,
          ),
        );
      return;
    case 'receber-memoria':
      void nucleo.receberMemoriaInteira(v.id).then((r) => avisarDoAnexo(v.id, r, true));
      return;
    case 'chat-completo':
      void lerChatCompleto(v);
      return;
    case 'copiar-de-novo':
      copiarDeNovo(v);
      return;
    default:
      return acao satisfies never;
  }
}

/** Delegar ou comparar. No comparar, a caixa aparece embaixo e os chats sobem pra caber. */
async function mudarModoDaJanela(modo: Modo): Promise<void> {
  const r = await nucleo.mudarModo(modo);
  if (!r.ok) {
    avisar(r.erro);
    return;
  }
  reencaixarTudo();
  enviarEstado();
}

/** A caixa de comparar: o Vitin escreveu e enviou (já é o OK dele), então vai direto, sem fila. */
async function compararEnviar(texto: string): Promise<void> {
  if (compararAgora.enviando) return;
  compararAgora.enviando = true;
  enviarEstado();
  try {
    const r = await nucleo.compararEnviar(texto);
    if (r.ok) {
      compararAgora.enviados++;
      avisar(`Enviado pra ${r.valor.map((id) => nucleo.nome(id)).join(', ')}.`);
    } else avisar(r.erro);
  } finally {
    compararAgora.enviando = false;
    enviarEstado();
  }
}

/** Liga dois chats por uma linha (pela barra de título ou pelo Config). */
function ligarChats(de: ChatId, para: ChatId): void {
  log(`ligando ${de} -> ${para}`);
  void nucleo.ligar(de, para).then(avisarSeErro);
}

async function executarDoPainel(c: ComandoDoPainel): Promise<void> {
  switch (c.tipo) {
    case 'aprovar':
      void nucleo.aprovar(c.id).then(avisarSeErro);
      return;
    case 'recusar':
      avisarSeErro(nucleo.rejeitar(c.id));
      return;
    case 'pausar-linha':
      void nucleo.pausarLinha(c.a, c.b).then(avisarSeErro);
      return;
    case 'retomar-linha':
      void nucleo.retomarLinha(c.a, c.b).then(avisarSeErro);
      return;
    case 'desligar':
      void nucleo.desligar(c.a, c.b).then(avisarSeErro);
      return;
    case 'modo-do-grupo':
      void nucleo.mudarModoDoGrupo(c.chat, c.modo).then(avisarSeErro);
      return;
    case 'copiar-memoria':
      copiarMemoria(c.chat);
      return;
    case 'limpar-memoria': {
      const r = nucleo.limparMemoriaDoGrupo(c.chat);
      if (!r.ok) avisar(r.erro);
      else
        avisar(
          `Memória do grupo limpa: ${r.valor} troca${r.valor === 1 ? '' : 's'} apagada${r.valor === 1 ? '' : 's'}. O próximo anexo começa do zero.`,
        );
      return;
    }
    case 'testar-adaptadores':
      void testarAdaptadores();
      return;
    case 'testar-anexo':
      void testarAnexos();
      return;
    case 'ler-coordenador':
      await lerCoordenadorAgora(true);
      return;
    case 'medir-modelos':
      void medirModelos();
      return;
    case 'esquecer-arrumacao':
      esquecerArrumacao();
      return;
    case 'adicionar-chat':
      abrirChat(c.ia);
      return;
    case 'chat': {
      const v = vivos.get(c.id);
      if (v !== undefined) executarAcaoDoChat(v, c.acao);
      return;
    }
    case 'ligar':
      if (vivos.has(c.de) && vivos.has(c.para)) ligarChats(c.de, c.para);
      return;
    case 'ler-modelos': {
      const v = vivos.get(c.id);
      if (v !== undefined) void mexerNoModelo(v, null);
      return;
    }
    case 'escolher-modelo': {
      const v = vivos.get(c.id);
      if (v !== undefined) void mexerNoModelo(v, c.nome);
      return;
    }
    case 'aba':
      abaDoPainel = c.aba;
      enviarEstado();
      return;
    case 'modo-da-janela':
      void mudarModoDaJanela(c.modo);
      return;
    case 'fechar-painel':
      mostrarPainel(false);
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
  ipcMain.handle(CANAL_PAINEL_PEDIR_ESTADO, (ev) => {
    if (!remetenteDoPainel(ev)) throw new Error('remetente não autorizado');
    return estadoDoPainel();
  });
  ipcMain.handle(CANAL_PAINEL_COMANDO, async (ev, bruto: unknown) => {
    if (!remetenteDoPainel(ev)) throw new Error('remetente não autorizado');
    const c = validarComandoDoPainel(bruto);
    if (!c) {
      log('comando inválido do painel ignorado');
      return false;
    }
    await executarDoPainel(c);
    return true;
  });
  ipcMain.handle(CANAL_PAINEL_TAREFAS, (ev, bruto: unknown) => {
    if (!remetenteDoPainel(ev)) throw new Error('remetente não autorizado');
    const c = validarComandoDeTarefas(bruto);
    if (!c) {
      log('comando inválido da aba Tarefas ignorado');
      return false;
    }
    // true = feito (ou em andamento); um texto = por que não deu (a tela mostra).
    const r = executarDeTarefas(c);
    enviarEstado();
    return r.ok ? true : r.erro;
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

function criarPainel(): WebContentsView {
  const view = new WebContentsView({ webPreferences: opcoesDaBarra(join(__dirname, 'preload-painel.js')) });
  protegerPaginaLocal(view.webContents, 'painel');
  view.webContents.on('did-finish-load', enviarEstado);
  void view.webContents.loadFile(join(__dirname, '..', 'interface', 'painel.html'));
  view.setVisible(false);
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
  await ate(
    () => !fundo?.webContents.isLoading() && chats.every((v) => v.carregou && !v.moldura.webContents.isLoading()),
    30_000,
  );
  await semaforo.ciclo();
  enviarEstado();
  // Dá tempo das páginas desenharem o estado que receberam (prova que o script rodou sob a CSP).
  const js = (wc: WebContents, codigo: string): Promise<unknown> => wc.executeJavaScript(codigo);
  await ate(
    async () => (await js(fundo!.webContents, 'document.querySelectorAll(".ficha").length')) === chats.length,
    5000,
  );
  const sonda =
    '({ janela: typeof window.janela === "object" ? Object.keys(window.janela) : null, moldura: typeof window.moldura === "object" ? Object.keys(window.moldura) : null, painel: typeof window.painel === "object" ? Object.keys(window.painel) : null, require: typeof require, process: typeof process })';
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
          csp: await js(
            wcMesa,
            'document.querySelector(\'meta[http-equiv="Content-Security-Policy"]\')?.getAttribute("content") ?? null',
          ),
          fichas: await js(wcMesa, 'Array.from(document.querySelectorAll(".ficha")).map((e) => e.textContent)'),
        },
        chats: doChat,
        painel: {
          sessaoDaBarra: painel!.webContents.session === ses.barra,
          mundoDaPagina: await js(painel!.webContents, sonda),
          visivel: painelAberto,
        },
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
  nucleo = new Nucleo({ relogio: relogioReal });
  nucleo.inscrever(() => {
    // Chegou coisa nova pra aprovar: o painel abre sozinho, porque o envio espera o OK do Vitin.
    const n = nucleo.pendentes().length;
    if (n > pendentesVistos && (!painelAberto || abaDoPainel !== 'aprovacao')) mostrarPainel(true, 'aprovacao');
    pendentesVistos = n;
    enviarEstado();
  });
  registrarIpc();
  const salva = SMOKE ? null : lerArrumacaoSalva();
  // Nunca maior que a tela: no notebook (1366x768) a janela de 1400x900 passava da borda.
  const tela = screen.getPrimaryDisplay().workAreaSize;
  janela = new BaseWindow({
    width: Math.min(salva?.janela?.width ?? 1400, tela.width),
    height: Math.min(salva?.janela?.height ?? 900, tela.height),
    title: 'Janela Multi-IA',
  });
  if (salva?.janela?.maximizada) janela.maximize();
  janela.on('resize', () => {
    reencaixarTudo();
    agendarSalvar();
  });
  janela.on('close', salvarAgora);
  janela.on('closed', () => {
    janela = null;
    app.quit();
  });
  mesa = new Mesa(areaDaMesa());
  fundo = criarFundo();
  janela.contentView.addChildView(fundo);
  painel = criarPainel();
  janela.contentView.addChildView(painel);
  reencaixarTudo();
  log('janela aberta, conteúdo em', JSON.stringify(janela.getContentBounds()));
  // A arrumação da última vez; sem ela, a de partida: um chat de cada IA, lado a lado.
  if (salva !== null && salva.chats.length > 0) void restaurarArrumacao(salva);
  else {
    for (const s of SITES) abrirChat(s.ia);
    restaurando = false;
  }
  if (SMOKE) {
    void rodarSmoke();
    return;
  }
  setInterval(() => void semaforo.ciclo(), INTERVALO_SEMAFORO_MS);
  setInterval(() => void varrer(), INTERVALO_VARREDURA_MS);
  setInterval(() => void olharTarefas(), INTERVALO_TAREFAS_MS);
});
