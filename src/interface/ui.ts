// A mesa: fundo da janela com a barra de ferramentas. Roda no navegador: sem import/export.
// Os tipos abaixo espelham src/janela/ipc.ts (a interface não pode importar: é script de navegador).

interface LuzUi { cor: 'verde' | 'vermelha' | 'cinza'; faltando: string[] }
interface PassoUi { passo: string; ok: boolean; detalhe: string }
interface ChatUi { id: string; ia: string; rotulo: string; visivel: boolean; frente: boolean; luz: LuzUi; teste: PassoUi[] }
interface EstadoUi { alturaBarra: number; ias: { ia: string; nome: string }[]; chats: ChatUi[]; testando: boolean }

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
  b.title = [
    c.visivel ? 'Trazer pra frente' : 'Escondido (continua gastando RAM): clique pra mostrar',
    c.luz.cor === 'vermelha' ? `Falta: ${c.luz.faltando.join(', ')}` : '',
  ].filter((t) => t !== '').join('\n');
  return b;
}

function desenhar(estado: EstadoUi): void {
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

document.getElementById('testar')?.addEventListener('click', () => {
  void api.comando({ tipo: 'testar-adaptadores' });
});
api.aoMudar(desenhar);
void api.pedirEstado().then(desenhar);
