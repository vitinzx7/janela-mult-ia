// A mesa: fundo da janela com a barra de ferramentas. Roda no navegador: sem import/export.
// Os tipos abaixo espelham src/janela/ipc.ts (a interface não pode importar: é script de navegador).

interface LuzUi { cor: 'verde' | 'vermelha' | 'cinza'; faltando: string[] }
interface PassoUi { passo: string; ok: boolean; detalhe: string }
interface QuadroUi { x: number; y: number; width: number; height: number }
interface ChatUi { id: string; ia: string; rotulo: string; visivel: boolean; frente: boolean; mestre: boolean; quadro: QuadroUi; luz: LuzUi; teste: PassoUi[] }
interface LinhaUi { a: string; b: string; estado: 'ativa' | 'pausada' }
interface EstadoUi {
  alturaBarra: number;
  ias: { ia: string; nome: string }[];
  chats: ChatUi[];
  linhas: LinhaUi[];
  pendentes: number;
  painelAberto: boolean;
  aviso: string | null;
  testando: boolean;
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
  b.className = `ficha${c.frente ? ' frente' : ''}${c.visivel ? '' : ' escondido'}`;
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

function desenhar(estado: EstadoUi): void {
  desenharLinhas(estado);
  const aviso = document.getElementById('aviso');
  const painel = document.getElementById('botao-painel');
  if (aviso) aviso.textContent = estado.aviso ?? '';
  if (painel) {
    painel.textContent = estado.pendentes > 0 ? `Painel (${estado.pendentes})` : 'Painel';
    painel.className = estado.pendentes > 0 ? 'tem' : '';
    painel.title = estado.painelAberto ? 'Fechar o painel' : 'Abrir a fila de aprovação e as linhas';
  }
  document.documentElement.style.setProperty('--altura-barra', `${estado.alturaBarra}px`);
  const adicionar = document.getElementById('adicionar');
  const chats = document.getElementById('chats');
  const testar = document.getElementById('testar') as HTMLButtonElement | null;
  const resumo = document.getElementById('resumo-teste');
  if (!adicionar || !chats || !testar || !resumo) return;

  adicionar.replaceChildren(
    ...estado.ias.map(({ ia, nome }) => {
      const b = botao(`+ ${nome}`, () => void api.comando({ tipo: 'adicionar-chat', ia }));
      b.title = `Abrir mais um chat do ${nome}`;
      return b;
    }),
  );
  chats.replaceChildren(...estado.chats.map(ficha));

  testar.disabled = estado.testando || estado.chats.length === 0;
  const testarAnexo = document.getElementById('testar-anexo') as HTMLButtonElement | null;
  if (testarAnexo) testarAnexo.disabled = testar.disabled;
  resumo.replaceChildren(
    ...estado.chats
      .filter((c) => c.teste.length > 0)
      .map((c) => {
        const ultimo = c.teste[c.teste.length - 1];
        const ok = ultimo !== undefined && ultimo.ok;
        const span = elemento('span', `${c.rotulo}: ${ok ? 'ok' : `${ultimo?.passo ?? '?'} FALHOU`}  `, ok ? 'passo-ok' : 'passo-falhou');
        span.title = c.teste.map((t) => `${t.passo}: ${t.detalhe}`).join('\n');
        return span;
      }),
  );
}

document.getElementById('botao-painel')?.addEventListener('click', () => {
  void api.comando({ tipo: 'alternar-painel' });
});
document.getElementById('testar')?.addEventListener('click', () => {
  void api.comando({ tipo: 'testar-adaptadores' });
});
document.getElementById('testar-anexo')?.addEventListener('click', () => {
  void api.comando({ tipo: 'testar-anexo' });
});
api.aoMudar(desenhar);
void api.pedirEstado().then(desenhar);
