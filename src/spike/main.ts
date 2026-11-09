// SPIKE DESCARTÁVEL: fica na branch spike/paineis, não vai pra main.
import { app, BaseWindow, Menu, session, shell, WebContentsView } from 'electron';
import type { Session, WebContents } from 'electron';
import { readFileSync } from 'node:fs';
import { opcoesDoPainel, PARTICAO } from './opcoes';
import { decidirAbertura, scriptAcharCaixa, SITES, TEXTO_TESTE } from './sites';
import type { SiteSpike } from './sites';

const SMOKE = process.env['JANELA_SPIKE_SMOKE'] === '1';
const BLANK = process.env['JANELA_SPIKE_URLS'] === 'blank';
const USER_DATA = process.env['JANELA_USER_DATA'];
if (USER_DATA) app.setPath('userData', USER_DATA);

const MUNDO_ISOLADO = 1000;

interface Painel {
  readonly site: SiteSpike;
  view: WebContentsView | null;
  visivel: boolean;
  carregou: boolean;
}

const paineis: Painel[] = SITES.map((site) => ({ site, view: null, visivel: true, carregou: false }));
const rotuloPorWcId = new Map<number, string>();
const hostsPorRotulo = new Map<string, Map<string, number>>();
let janela: BaseWindow | null = null;

function log(...partes: unknown[]): void {
  console.log('[spike]', ...partes);
}

function hostDe(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function instrumentar(wc: WebContents, rotulo: string): void {
  rotuloPorWcId.set(wc.id, rotulo);
  wc.on('will-navigate', (ev) => log(rotulo, 'will-navigate', hostDe(ev.url)));
  wc.on('did-navigate', (_e, url) => log(rotulo, 'did-navigate', hostDe(url)));
  wc.setWindowOpenHandler((d) => {
    const dec = decidirAbertura(d.url);
    log(rotulo, 'window-open', dec.acao, hostDe(d.url), '-', dec.motivo);
    if (dec.acao === 'popup') {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, webPreferences: opcoesDoPainel() } };
    }
    if (dec.acao === 'externo') void shell.openExternal(d.url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', (filha, detalhes) => {
    log(rotulo, 'popup criado', hostDe(detalhes.url));
    instrumentar(filha.webContents, `${rotulo}/popup`);
    // Depois do 'closed' o webContents já foi destruído: guarda o id antes.
    const idFilha = filha.webContents.id;
    filha.on('closed', () => rotuloPorWcId.delete(idFilha));
  });
}

function configurarSessao(ses: Session): void {
  ses.setSpellCheckerEnabled(false);
  ses.setPermissionRequestHandler((_wc, permissao, responder, detalhes) => {
    log('permissão pedida (NEGADA):', permissao, hostDe(detalhes.requestingUrl ?? ''));
    responder(false);
  });
  ses.setPermissionCheckHandler((_wc, permissao, origem) => {
    log('permissão checada (NEGADA):', permissao, hostDe(origem));
    return false;
  });
  ses.webRequest.onCompleted((d) => {
    const rotulo = d.webContentsId === undefined ? 'app' : (rotuloPorWcId.get(d.webContentsId) ?? 'outro');
    const mapa = hostsPorRotulo.get(rotulo) ?? new Map<string, number>();
    const host = hostDe(d.url);
    mapa.set(host, (mapa.get(host) ?? 0) + 1);
    hostsPorRotulo.set(rotulo, mapa);
  });
}

function reposicionar(): void {
  if (!janela) return;
  const { width, height } = janela.getContentBounds();
  const visiveis = paineis.filter((p) => p.view && p.visivel);
  const larg = visiveis.length > 0 ? Math.floor(width / visiveis.length) : 0;
  let x = 0;
  for (const p of paineis) {
    if (!p.view) continue;
    p.view.setVisible(p.visivel);
    if (p.visivel) {
      p.view.setBounds({ x, y: 0, width: larg, height });
      x += larg;
    }
  }
}

function abrirPainel(p: Painel): void {
  if (!janela || p.view) return;
  const view = new WebContentsView({ webPreferences: opcoesDoPainel() });
  p.view = view;
  p.carregou = false;
  const wc = view.webContents;
  instrumentar(wc, p.site.id);
  const fim = (): void => {
    p.carregou = true;
  };
  wc.once('did-finish-load', fim);
  wc.once('did-fail-load', fim);
  janela.contentView.addChildView(view);
  reposicionar();
  void wc.loadURL(BLANK ? 'about:blank' : p.site.url).catch((e: unknown) => log(p.site.id, 'loadURL falhou:', String(e)));
  log(p.site.id, 'aberto');
}

function fecharPainel(p: Painel): void {
  if (!janela || !p.view) return;
  const view = p.view;
  const wc = view.webContents;
  rotuloPorWcId.delete(wc.id);
  janela.contentView.removeChildView(view);
  p.view = null;
  if (!wc.isDestroyed()) wc.close();
  reposicionar();
  log(p.site.id, 'fechado (webContents destruído)');
}

function alternarVisivel(p: Painel): void {
  if (!p.view) return;
  p.visivel = !p.visivel;
  reposicionar();
  log(p.site.id, p.visivel ? 'mostrado' : 'escondido (continua gastando RAM)');
}

function alternarAberto(p: Painel): void {
  if (p.view) fecharPainel(p);
  else {
    p.visivel = true;
    abrirPainel(p);
  }
}

// ---- RAM ----
interface Linha {
  readonly nome: string;
  readonly pid: number | null;
  readonly mb: number;
  readonly seccomp?: string;
  readonly noNewPrivs?: string;
}

function statusLinux(pid: number): { seccomp: string; noNewPrivs: string } | null {
  if (process.platform !== 'linux') return null;
  try {
    const t = readFileSync(`/proc/${pid}/status`, 'utf8');
    const campo = (nome: string): string => new RegExp(`^${nome}:\\s*(.*)$`, 'm').exec(t)?.[1] ?? '?';
    return { seccomp: campo('Seccomp'), noNewPrivs: campo('NoNewPrivs') };
  } catch {
    return null;
  }
}

function medirRam(): { linhas: Linha[]; totalMb: number } {
  const metricas = app.getAppMetrics();
  const mb = (kb: number): number => Math.round((kb / 1024) * 10) / 10;
  const usados = new Set<number>();
  const linhas: Linha[] = [];
  for (const p of paineis) {
    if (!p.view || p.view.webContents.isDestroyed()) {
      linhas.push({ nome: `painel ${p.site.id} (fechado)`, pid: null, mb: 0 });
      continue;
    }
    const pid = p.view.webContents.getOSProcessId();
    usados.add(pid);
    const m = metricas.find((x) => x.pid === pid);
    const st = statusLinux(pid);
    linhas.push({
      nome: `painel ${p.site.id}`,
      pid,
      mb: mb(m?.memory.workingSetSize ?? 0),
      ...(st ? { seccomp: st.seccomp, noNewPrivs: st.noNewPrivs } : {}),
    });
  }
  const soma = (filtro: (t: string) => boolean): number =>
    mb(metricas.filter((m) => !usados.has(m.pid) && filtro(m.type)).reduce((a, m) => a + m.memory.workingSetSize, 0));
  linhas.push({ nome: 'Browser', pid: null, mb: soma((t) => t === 'Browser') });
  linhas.push({ nome: 'GPU', pid: null, mb: soma((t) => t === 'GPU') });
  linhas.push({ nome: 'outros (utility, zygote, popups...)', pid: null, mb: soma((t) => t !== 'Browser' && t !== 'GPU') });
  const totalMb = mb(metricas.reduce((a, m) => a + m.memory.workingSetSize, 0));
  return { linhas, totalMb };
}

function hostsComoObjeto(): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [rotulo, mapa] of hostsPorRotulo) out[rotulo] = Object.fromEntries(mapa);
  return out;
}

function imprimirMedicao(motivo: string): void {
  const { linhas, totalMb } = medirRam();
  const l = [`--- RAM (${motivo}) ---`];
  for (const x of linhas) {
    const extra = x.seccomp !== undefined ? `  Seccomp=${x.seccomp} NoNewPrivs=${x.noNewPrivs}` : '';
    l.push(`${x.nome.padEnd(38)} ${String(x.pid ?? '-').padStart(7)} ${x.mb.toFixed(1).padStart(9)} MB${extra}`);
  }
  l.push(`${'TOTAL'.padEnd(38)} ${''.padStart(7)} ${totalMb.toFixed(1).padStart(9)} MB`);
  l.push('--- hosts contactados por painel (contagem de requisições) ---');
  for (const [rotulo, hosts] of Object.entries(hostsComoObjeto())) {
    l.push(`${rotulo}: ${Object.entries(hosts).map(([h, n]) => `${h}x${n}`).join(', ')}`);
  }
  console.log(l.join('\n'));
}

// ---- escrever / enviar (seletores NÃO VERIFICADOS, ver sites.ts) ----
async function escreverTeste(): Promise<void> {
  for (const p of paineis) {
    if (!p.view) continue;
    const wc = p.view.webContents;
    wc.focus();
    try {
      const achou: unknown = await wc.executeJavaScriptInIsolatedWorld(MUNDO_ISOLADO, [
        { code: scriptAcharCaixa(p.site.seletoresCaixa) },
      ]);
      if (typeof achou !== 'string') {
        log(p.site.id, 'escrever: NENHUM seletor achou a caixa. Candidatos:', p.site.seletoresCaixa.join(' | '));
        continue;
      }
      log(p.site.id, 'escrever: achou o seletor', achou);
      await wc.insertText(TEXTO_TESTE);
      log(p.site.id, 'escrever: insertText feito');
    } catch (e) {
      log(p.site.id, 'escrever falhou:', String(e));
    }
  }
}

function enviarNosAbertos(): void {
  for (const p of paineis) {
    if (!p.view) continue;
    const wc = p.view.webContents;
    wc.focus();
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    log(p.site.id, 'enviar: Enter mandado');
  }
}

// ---- menu ----
function montarMenu(): Menu {
  return Menu.buildFromTemplate([
    {
      label: 'Painéis',
      submenu: [
        ...paineis.map((p, i) => ({
          label: `Esconder/mostrar ${p.site.nome}`,
          accelerator: `Ctrl+${i + 1}`,
          click: () => alternarVisivel(p),
        })),
        { type: 'separator' as const },
        ...paineis.map((p, i) => ({
          label: `Fechar/reabrir ${p.site.nome}`,
          accelerator: `Ctrl+Shift+${i + 1}`,
          click: () => alternarAberto(p),
        })),
      ],
    },
    {
      label: 'Spike',
      submenu: [
        { label: 'Medir RAM e rede', accelerator: 'Ctrl+M', click: () => imprimirMedicao('menu') },
        { label: 'Escrever teste nos abertos', accelerator: 'Ctrl+T', click: () => void escreverTeste() },
        { label: 'Enviar nos abertos', accelerator: 'Ctrl+Shift+T', click: () => enviarNosAbertos() },
        { type: 'separator' },
        { label: 'Sair', accelerator: 'Ctrl+Q', click: () => app.quit() },
      ],
    },
  ]);
}

// ---- smoke ----
function webPrefsEfetivas(wc: WebContents): unknown {
  // Não consta no electron.d.ts 45.2.3; usa se existir em tempo de execução.
  const f = (wc as unknown as { getLastWebPreferences?: () => unknown }).getLastWebPreferences;
  return typeof f === 'function' ? f.call(wc) : 'indisponível nesta versão';
}

function rodarSmoke(): void {
  const { linhas, totalMb } = medirRam();
  const prefs: Record<string, unknown> = {};
  for (const p of paineis) if (p.view) prefs[p.site.id] = webPrefsEfetivas(p.view.webContents);
  console.log('SMOKE ' + JSON.stringify({ totalMb, linhas, hosts: hostsComoObjeto(), webPreferences: prefs }));
  app.exit(0);
}

function esperarCarregar(): void {
  const inicio = Date.now();
  const t = setInterval(() => {
    const todos = paineis.every((p) => p.carregou);
    if (todos || Date.now() - inicio > 25_000) {
      clearInterval(t);
      rodarSmoke();
    }
  }, 250);
}

let medidaFinalFeita = false;
app.on('before-quit', () => {
  if (SMOKE || medidaFinalFeita) return;
  medidaFinalFeita = true;
  imprimirMedicao('ao sair');
});

void app.whenReady().then(() => {
  configurarSessao(session.fromPartition(PARTICAO));
  janela = new BaseWindow({ width: 1400, height: 900, title: 'Janela Multi-IA (spike)' });
  janela.setMenu(montarMenu());
  janela.on('resize', reposicionar);
  janela.on('closed', () => {
    janela = null;
    app.quit();
  });
  for (const p of paineis) abrirPainel(p);
  if (SMOKE) esperarCarregar();
  else setTimeout(() => imprimirMedicao('30 s após abrir'), 30_000);
});
