// O painel: a fila de aprovação (o texto exato de cada envio, aprovar e recusar) e as linhas (pausar,
// retomar, desligar). Roda no navegador: sem import/export, e dentro de uma função pra não colidir com
// os nomes da mesa e da moldura, que compilam junto. Os tipos espelham src/janela/ipc.ts.
(() => {
  interface EnvioUi { id: string; tipo: string; destino: string; origem: string | null; sobre: string | null; texto: string; tokens: number }
  interface LinhaUi { a: string; b: string; estado: 'ativa' | 'pausada'; nomeA: string; nomeB: string }
  interface GrupoUi { chats: string[]; mestre: string | null; modo: 'agente' | 'memoria-unica'; chat: string }
  interface EstadoUi { pendentes: EnvioUi[]; linhas: LinhaUi[]; grupos: GrupoUi[]; aviso: string | null }
  interface ApiDoPainel {
    pedirEstado(): Promise<EstadoUi>;
    comando(c: { tipo: string; id?: string; a?: string; b?: string; chat?: string; modo?: string }): Promise<boolean>;
    aoMudar(cb: (e: EstadoUi) => void): void;
  }
  const api = (window as unknown as { painel: ApiDoPainel }).painel;

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, texto = '', classe = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    // Sempre textContent: o texto das IAs nunca vira HTML.
    e.textContent = texto;
    if (classe) e.className = classe;
    return e;
  }

  function botao(texto: string, classe: string, aoClicar: () => void, dica = ''): HTMLButtonElement {
    const b = el('button', texto, classe);
    b.type = 'button';
    if (dica) b.title = dica;
    b.addEventListener('click', aoClicar);
    return b;
  }

  /** De onde pra onde, em português: é o que o Vitin lê antes de aprovar. */
  function rota(e: EnvioUi): string {
    switch (e.tipo) {
      case 'instrucao':
        return e.sobre ? `Aviso pro mestre ${e.destino} (sobre ${e.sobre})` : `Instrução pro mestre ${e.destino}`;
      case 'pedir-contexto':
        return `Pedido de contexto pro mestre ${e.destino} (${e.sobre ?? '?'} entrou)`;
      case 'contexto':
        return `Contexto: ${e.origem ?? '?'} → ${e.destino}`;
      case 'pedido':
        return `Pedido: ${e.origem ?? '?'} → ${e.destino}`;
      case 'resultado':
        return `Resposta: ${e.origem ?? '?'} → ${e.destino}`;
      default:
        return `${e.tipo} → ${e.destino}`;
    }
  }

  function desenhar(estado: EstadoUi): void {
    const titulo = document.getElementById('titulo');
    const aviso = document.getElementById('aviso');
    const fila = document.getElementById('fila');
    const linhas = document.getElementById('linhas');
    if (!titulo || !aviso || !fila || !linhas) return;

    titulo.textContent = `Fila de aprovação (${estado.pendentes.length})`;
    aviso.textContent = estado.aviso ?? '';

    fila.replaceChildren(
      ...(estado.pendentes.length === 0
        ? [el('p', 'Nada esperando o seu OK.', 'vazio')]
        : estado.pendentes.map((e) => {
            const card = el('div', '', 'envio');
            card.append(
              el('div', rota(e), 'rota'),
              el('div', `~${e.tokens} tokens; vai colado assim:`, 'custo'),
              el('pre', e.texto),
            );
            const bs = el('div', '', 'botoes');
            bs.append(
              botao('Aprovar', 'aprovar', () => void api.comando({ tipo: 'aprovar', id: e.id }), `Cola e envia em ${e.destino}`),
              botao('Recusar', 'recusar', () => void api.comando({ tipo: 'recusar', id: e.id })),
            );
            card.append(bs);
            return card;
          })),
    );

    const doGrupo = (chats: string[]): LinhaUi[] => estado.linhas.filter((l) => chats.includes(l.nomeA) && chats.includes(l.nomeB));
    linhas.replaceChildren(
      ...(estado.grupos.length === 0
        ? [el('p', 'Nenhuma linha. Clique em "ligar" num chat e depois em "ligar aqui" em outro.', 'vazio')]
        : estado.grupos.map((g) => {
            const bloco = el('div', '', 'grupo');
            const memoria = g.modo === 'memoria-unica';
            const modo = el('div', '', 'modo');
            modo.append(
              el(
                'span',
                memoria
                  ? 'Memória única: o que falta vem anexado no chat que você clicar (sem enviar).'
                  : g.mestre
                    ? `Mestre: ★ ${g.mestre}`
                    : 'Sem mestre (dê o crachá ★ a um chat do grupo)',
              ),
              memoria
                ? botao('Modo agente', '', () => void api.comando({ tipo: 'modo-do-grupo', chat: g.chat, modo: 'agente' }), 'Volta pro delegar, com crachá; a memória para de olhar o grupo')
                : botao('Memória única', '', () => void api.comando({ tipo: 'modo-do-grupo', chat: g.chat, modo: 'memoria-unica' }), 'Os chats do grupo viram um só: cada troca é guardada e o que falta vai anexado no chat que você clicar. Tira o crachá do grupo.'),
            );
            bloco.append(modo);
            for (const l of doGrupo(g.chats)) {
              const linha = el('div', '', `linha ${l.estado}`);
              const pausada = l.estado === 'pausada';
              linha.append(
                el('span', `${l.nomeA} — ${l.nomeB}${pausada ? ' (pausada)' : ''}`),
                botao(pausada ? 'Retomar' : 'Pausar', '', () => void api.comando({ tipo: pausada ? 'retomar-linha' : 'pausar-linha', a: l.a, b: l.b })),
                botao('Desligar', 'desligar', () => void api.comando({ tipo: 'desligar', a: l.a, b: l.b }), 'Tira a linha; a próxima ligação ao mestre abre conversa nova'),
              );
              bloco.append(linha);
            }
            return bloco;
          })),
    );
  }

  document.getElementById('fechar')?.addEventListener('click', () => void api.comando({ tipo: 'fechar-painel' }));
  api.aoMudar(desenhar);
  void api.pedirEstado().then(desenhar);
})();
