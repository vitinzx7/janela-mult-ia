// A mesa: fundo da janela com a barra de ferramentas. Roda no navegador: sem import/export.
// Os tipos abaixo espelham src/janela/ipc.ts (a interface não pode importar: é script de navegador).

interface LuzUi {
  cor: 'verde' | 'vermelha' | 'cinza';
  faltando: string[];
}
interface QuadroUi {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface ChatUi {
  id: string;
  ia: string;
  rotulo: string;
  visivel: boolean;
  frente: boolean;
  mestre: boolean;
  quadro: QuadroUi;
  luz: LuzUi;
  cor: string | null;
}
type LadoUi = 'esquerda' | 'direita' | 'cima' | 'baixo';
interface PontaUi {
  lado: LadoUi;
  x: number;
  y: number;
}
interface LinhaUi {
  a: string;
  b: string;
  estado: 'ativa' | 'pausada';
  cor: string;
  pontas: { a: PontaUi; b: PontaUi } | null;
}
interface EstadoUi {
  alturaBarra: number;
  ias: { ia: string; nome: string }[];
  chats: ChatUi[];
  linhas: LinhaUi[];
  pendentes: number;
  painelAberto: boolean;
  aba: 'aprovacao' | 'tarefas' | 'config';
  aviso: string | null;
  comparar: { ligado: boolean; destinos: string[]; enviando: boolean; enviados: number; altura: number };
}

interface ApiDaJanela {
  pedirEstado(): Promise<EstadoUi>;
  comando(c: { tipo: string; ia?: string; id?: string; texto?: string; modo?: string; aba?: string }): Promise<boolean>;
  aoMudar(cb: (e: EstadoUi) => void): void;
}
// Exposta pelo preload via contextBridge.
const api = (window as unknown as { janela: ApiDaJanela }).janela;

function elemento<K extends keyof HTMLElementTagNameMap>(tag: K, texto = '', classe = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  // Sempre textContent: nada que vem do estado vira HTML.
  el.textContent = texto;
  if (classe) el.className = classe;
  return el;
}

function botao(texto: string, aoClicar: () => void, desligado = false): HTMLButtonElement {
  const b = elemento('button', texto);
  b.type = 'button';
  b.disabled = desligado;
  b.addEventListener('click', aoClicar);
  return b;
}

function ficha(c: ChatUi): HTMLButtonElement {
  const b = botao('', () => void api.comando({ tipo: 'mostrar-chat', id: c.id }));
  b.className = `ficha ${c.ia}${c.frente ? ' frente' : ''}${c.visivel ? '' : ' escondido'}${c.cor === null ? '' : ' em-grupo'}`;
  if (c.cor !== null) b.style.setProperty('--cor-grupo', c.cor);
  const luz = elemento('span', '', `luz ${c.luz.cor}`);
  b.append(luz, elemento('span', c.rotulo));
  if (c.mestre) b.append(elemento('span', '★', 'estrela'));
  b.title = [
    c.visivel ? 'Trazer pra frente' : 'Escondido (continua gastando RAM): clique pra mostrar',
    c.luz.cor === 'vermelha' ? `Falta: ${c.luz.faltando.join(', ')}` : '',
  ]
    .filter((t) => t !== '')
    .join('\n');
  return b;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Pra onde o cabo sai de cada lado (o controle da curva puxa nessa direção). */
const SAIDA: Record<LadoUi, [number, number]> = { esquerda: [-1, 0], direita: [1, 0], cima: [0, -1], baixo: [0, 1] };

function elementoSvg(tag: string, atributos: Record<string, string>): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v);
  return e;
}

/**
 * O plug: um cabo curvo entre as beiras dos dois chats, com um plugue redondo em cada ponta, na cor do grupo.
 * Os chats ficam por cima da mesa, então aparece o pedaço do vão; cada moldura desenha o plugue na própria
 * borda, que aparece mesmo quando o vão é estreito. Linha pausada: tracejada e apagada.
 */
function desenharLinhas(estado: EstadoUi): void {
  const svg = document.getElementById('linhas');
  if (!svg) return;
  svg.replaceChildren(
    ...estado.linhas.flatMap((l) => {
      if (l.pontas === null) return [];
      const { a, b } = l.pontas;
      const distancia = Math.hypot(b.x - a.x, b.y - a.y);
      const k = Math.max(30, distancia * 0.4);
      // Barriga de cabo pendurado: o cabo cai um pouco (pra baixo, ou pro lado quando um chat está em cima do
      // outro), em vez de virar uma linha reta quando os dois estão na mesma altura.
      const barriga = Math.min(70, Math.max(14, distancia * 0.15));
      const deLado = a.lado === 'esquerda' || a.lado === 'direita';
      const [qx, qy] = deLado ? [0, barriga] : [barriga, 0];
      const [sax, say] = SAIDA[a.lado];
      const [sbx, sby] = SAIDA[b.lado];
      const d = `M ${a.x} ${a.y} C ${a.x + sax * k + qx} ${a.y + say * k + qy}, ${b.x + sbx * k + qx} ${b.y + sby * k + qy}, ${b.x} ${b.y}`;
      const pausada = l.estado === 'pausada';
      const grupo = elementoSvg('g', { class: `cabo${pausada ? ' pausada' : ''}` });
      // Pelo CSSOM, não pelo atributo style: a CSP da mesa (style-src 'self') bloqueia estilo em atributo.
      grupo.style.setProperty('--cor-grupo', l.cor);
      grupo.append(
        elementoSvg('path', { d, class: 'sombra' }),
        elementoSvg('path', { d, class: 'fio' }),
        elementoSvg('circle', { cx: String(a.x), cy: String(a.y), r: '6', class: 'plugue' }),
        elementoSvg('circle', { cx: String(b.x), cy: String(b.y), r: '6', class: 'plugue' }),
      );
      return [grupo];
    }),
  );
}

/** O "+" abre ali mesmo, na barra, as IAs que dá pra abrir; escolher uma (ou o ×) fecha. */
let novoAberto = false;
let ultimo: EstadoUi | null = null;

function desenharNovo(): void {
  const abrir = document.getElementById('abrir-novo');
  const opcoes = document.getElementById('opcoes-novo');
  if (!abrir || !opcoes || ultimo === null) return;
  abrir.textContent = novoAberto ? '×' : '+';
  abrir.title = novoAberto ? 'Fechar' : 'Abrir mais um chat';
  opcoes.hidden = !novoAberto;
  opcoes.replaceChildren(
    ...ultimo.ias.map(({ ia, nome }) => {
      const b = botao(nome, () => {
        novoAberto = false;
        desenharNovo();
        void api.comando({ tipo: 'adicionar-chat', ia });
      });
      b.title = `Abrir mais um chat do ${nome}`;
      b.className = ia;
      return b;
    }),
  );
}

function desenhar(estado: EstadoUi): void {
  ultimo = estado;
  desenharLinhas(estado);
  const aviso = document.getElementById('aviso');
  const painel = document.getElementById('botao-painel');
  if (aviso) {
    aviso.textContent = estado.aviso ?? '';
    aviso.title = estado.aviso ?? '';
  }
  const aprovacao = document.getElementById('botao-aprovacao');
  if (aprovacao) {
    const n = estado.pendentes;
    const aberta = estado.painelAberto && estado.aba === 'aprovacao';
    aprovacao.textContent = n > 0 ? `Aprovação · ${n}` : 'Aprovação';
    aprovacao.className = `${n > 0 ? 'tem' : ''}${aberta ? ' aberto' : ''}`;
    aprovacao.title = aberta
      ? 'Fechar a aprovação'
      : n > 0
        ? `${n} envio(s) esperando o seu OK`
        : 'O que a janela quer mandar por conta própria espera o seu OK aqui';
  }
  const tarefas = document.getElementById('botao-tarefas');
  if (tarefas) {
    const aberta = estado.painelAberto && estado.aba === 'tarefas';
    tarefas.className = aberta ? 'aberto' : '';
    tarefas.title = aberta ? 'Fechar as tarefas' : 'Tarefas: um chat novo por tarefa, com o boletim de cada uma';
  }
  if (painel) {
    const aberta = estado.painelAberto && estado.aba === 'config';
    painel.textContent = '⚙ Config';
    painel.className = aberta ? 'aberto' : '';
    painel.title = aberta ? 'Fechar a config' : 'Config: chats, grupos e linhas, comparar e avançado';
  }
  document.documentElement.style.setProperty('--altura-barra', `${estado.alturaBarra}px`);
  const chats = document.getElementById('chats');
  if (chats) chats.replaceChildren(...estado.chats.map(ficha));
  desenharNovo();
  desenharComparar(estado);
}

/** A caixa de comparar: o texto só sai da caixa quando o envio deu certo (o contador de enviados muda). */
let enviadosVistos = -1;
function desenharComparar(estado: EstadoUi): void {
  const caixa = document.getElementById('comparar');
  const texto = document.getElementById('texto-comparar') as HTMLTextAreaElement | null;
  const destinos = document.getElementById('destinos-comparar');
  const enviar = document.getElementById('enviar-comparar') as HTMLButtonElement | null;
  if (!caixa || !texto || !destinos || !enviar) return;
  const c = estado.comparar;
  caixa.hidden = !c.ligado;
  document.documentElement.style.setProperty('--altura-comparar', `${c.altura}px`);
  if (enviadosVistos >= 0 && c.enviados > enviadosVistos) texto.value = '';
  enviadosVistos = c.enviados;
  texto.disabled = c.enviando;
  destinos.textContent =
    c.destinos.length === 0 ? 'Nenhum chat ligado: ligue chats pra comparar' : `Vai pra: ${c.destinos.join(', ')}`;
  enviar.textContent = c.enviando ? 'Enviando…' : 'Enviar';
  enviar.disabled = c.enviando || c.destinos.length === 0;
}

function enviarComparar(): void {
  const texto = document.getElementById('texto-comparar') as HTMLTextAreaElement | null;
  if (
    !texto ||
    texto.value.trim() === '' ||
    ultimo === null ||
    ultimo.comparar.enviando ||
    ultimo.comparar.destinos.length === 0
  )
    return;
  void api.comando({ tipo: 'comparar-enviar', texto: texto.value });
}

document.getElementById('enviar-comparar')?.addEventListener('click', enviarComparar);
document.getElementById('texto-comparar')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    enviarComparar();
  }
});
document.getElementById('sair-comparar')?.addEventListener('click', () => {
  void api.comando({ tipo: 'modo-da-janela', modo: 'delegar' });
});
document.getElementById('botao-painel')?.addEventListener('click', () => {
  void api.comando({ tipo: 'abrir-painel', aba: 'config' });
});
document.getElementById('botao-aprovacao')?.addEventListener('click', () => {
  void api.comando({ tipo: 'abrir-painel', aba: 'aprovacao' });
});
document.getElementById('botao-tarefas')?.addEventListener('click', () => {
  void api.comando({ tipo: 'abrir-painel', aba: 'tarefas' });
});
document.getElementById('abrir-novo')?.addEventListener('click', () => {
  novoAberto = !novoAberto;
  desenharNovo();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && novoAberto) {
    novoAberto = false;
    desenharNovo();
  }
});
api.aoMudar(desenhar);
void api.pedirEstado().then(desenhar);
