// A mesa: fundo da janela com a barra de ferramentas. Roda no navegador: sem import/export.
// Os tipos abaixo espelham src/janela/ipc.ts (a interface não pode importar: é script de navegador).

interface LuzUi { cor: 'verde' | 'vermelha' | 'cinza'; faltando: string[] }
interface QuadroUi { x: number; y: number; width: number; height: number }
interface ChatUi { id: string; ia: string; rotulo: string; visivel: boolean; frente: boolean; mestre: boolean; quadro: QuadroUi; luz: LuzUi }
interface LinhaUi { a: string; b: string; estado: 'ativa' | 'pausada' }
interface EstadoUi {
  alturaBarra: number;
  ias: { ia: string; nome: string }[];
  chats: ChatUi[];
  linhas: LinhaUi[];
  pendentes: number;
  painelAberto: boolean;
  aviso: string | null;
}

interface ApiDaJanela {
  pedirEstado(): Promise<EstadoUi>;
  comando(c: { tipo: string; ia?: string; id?: string }): Promise<boolean>;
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
  b.className = `ficha ${c.ia}${c.frente ? ' frente' : ''}${c.visivel ? '' : ' escondido'}`;
  const luz = elemento('span', '', `luz ${c.luz.cor}`);
  b.append(luz, elemento('span', c.rotulo));
  if (c.mestre) b.append(elemento('span', '★', 'estrela'));
  b.title = [
    c.visivel ? 'Trazer pra frente' : 'Escondido (continua gastando RAM): clique pra mostrar',
    c.luz.cor === 'vermelha' ? `Falta: ${c.luz.faltando.join(', ')}` : '',
  ].filter((t) => t !== '').join('\n');
  return b;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Uma linha do centro de um quadro ao centro do outro: o pedaço que aparece é o do vão entre eles. */
function desenharLinhas(estado: EstadoUi): void {
  const svg = document.getElementById('linhas');
  if (!svg) return;
  const porId = new Map(estado.chats.filter((c) => c.visivel).map((c) => [c.id, c.quadro]));
  const centro = (q: QuadroUi): [number, number] => [q.x + q.width / 2, q.y + q.height / 2];
  svg.replaceChildren(
    ...estado.linhas.flatMap((l) => {
      const qa = porId.get(l.a);
      const qb = porId.get(l.b);
      if (!qa || !qb) return [];
      const [x1, y1] = centro(qa);
      const [x2, y2] = centro(qb);
      const linha = document.createElementNS(SVG, 'line');
      linha.setAttribute('x1', String(x1));
      linha.setAttribute('y1', String(y1));
      linha.setAttribute('x2', String(x2));
      linha.setAttribute('y2', String(y2));
      if (l.estado === 'pausada') linha.setAttribute('class', 'pausada');
      return [linha];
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
  if (painel) {
    painel.textContent = estado.pendentes > 0 ? `⚙ Config · ${estado.pendentes}` : '⚙ Config';
    painel.className = `${estado.pendentes > 0 ? 'tem' : ''}${estado.painelAberto ? ' aberto' : ''}`;
    painel.title =
      estado.pendentes > 0
        ? `${estado.pendentes} envio(s) esperando o seu OK`
        : estado.painelAberto
          ? 'Fechar a config'
          : 'Config: aprovação, grupos e linhas, testes';
  }
  document.documentElement.style.setProperty('--altura-barra', `${estado.alturaBarra}px`);
  const chats = document.getElementById('chats');
  if (chats) chats.replaceChildren(...estado.chats.map(ficha));
  desenharNovo();
}

document.getElementById('botao-painel')?.addEventListener('click', () => {
  void api.comando({ tipo: 'alternar-painel' });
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
