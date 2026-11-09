// A config: seções que abrem e fecham. Aprovação (o texto exato de cada envio, aprovar e recusar),
// grupos e linhas (o modo de cada grupo; pausar, retomar, desligar) e testes. Roda no navegador: sem
// import/export, e dentro de uma função pra não colidir com os nomes da mesa e da moldura, que compilam
// junto. Os tipos espelham src/janela/ipc.ts.
(() => {
  interface EnvioUi { id: string; tipo: string; destino: string; origem: string | null; sobre: string | null; texto: string; tokens: number }
  interface LinhaUi { a: string; b: string; estado: 'ativa' | 'pausada'; nomeA: string; nomeB: string }
  interface GrupoUi { chats: string[]; mestre: string | null; modo: 'agente' | 'memoria-unica'; chat: string }
  interface PassoUi { passo: string; ok: boolean; detalhe: string }
  interface TesteUi { rotulo: string; passos: PassoUi[]; anexo: string | null }
  interface EstadoUi {
    pendentes: EnvioUi[];
    linhas: LinhaUi[];
    grupos: GrupoUi[];
    aviso: string | null;
    testando: boolean;
    podeTestar: boolean;
    testes: TesteUi[];
  }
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

  /** Quantos envios havia no último desenho: chegou envio novo, a seção de aprovação abre sozinha. */
  let pendentesVistos = 0;
  /** As listas de linhas que o Vitin deixou abertas (por grupo), pra o redesenho não fechar. */
  const linhasAbertas = new Set<string>();

  function desenharFila(estado: EstadoUi, secao: HTMLDetailsElement, fila: HTMLElement): void {
    const n = estado.pendentes.length;
    const contagem = document.getElementById('n-fila');
    if (contagem) contagem.textContent = n > 0 ? String(n) : '';
    if (n > pendentesVistos) secao.open = true;
    pendentesVistos = n;
    fila.replaceChildren(
      ...(n === 0
        ? [el('p', 'Nada esperando o seu OK.', 'vazio')]
        : estado.pendentes.map((e) => {
            const card = el('div', '', 'envio');
            card.append(el('div', rota(e), 'rota'), el('div', `~${e.tokens} tokens; vai colado assim:`, 'custo'), el('pre', e.texto));
            const bs = el('div', '', 'botoes');
            bs.append(
              botao('Aprovar', 'aprovar', () => void api.comando({ tipo: 'aprovar', id: e.id }), `Cola e envia em ${e.destino}`),
              botao('Recusar', 'recusar', () => void api.comando({ tipo: 'recusar', id: e.id })),
            );
            card.append(bs);
            return card;
          })),
    );
  }

  function desenharGrupos(estado: EstadoUi, linhas: HTMLElement): void {
    const n = document.getElementById('n-grupos');
    if (n) n.textContent = estado.grupos.length > 0 ? `(${estado.grupos.length})` : '';
    const doGrupo = (chats: string[]): LinhaUi[] => estado.linhas.filter((l) => chats.includes(l.nomeA) && chats.includes(l.nomeB));
    linhas.replaceChildren(
      ...(estado.grupos.length === 0
        ? [el('p', 'Nenhuma linha. No ⋯ de um chat, "ligar"; depois "ligar aqui" em outro.', 'vazio')]
        : estado.grupos.map((g) => {
            const bloco = el('div', '', 'grupo');
            bloco.append(el('div', g.chats.join(' · '), 'nomes'));

            const memoria = g.modo === 'memoria-unica';
            const modo = (alvo: 'agente' | 'memoria-unica', texto: string, dica: string): HTMLButtonElement =>
              botao(texto, g.modo === alvo ? 'seg ativo' : 'seg', () => {
                if (g.modo !== alvo) void api.comando({ tipo: 'modo-do-grupo', chat: g.chat, modo: alvo });
              }, dica);
            const segmentos = el('div', '', 'segmentos');
            segmentos.append(
              modo('agente', 'Agente', 'Delegar: um mestre (★) pede às outras, com o seu OK'),
              modo('memoria-unica', 'Memória única', 'Os chats viram um só: cada troca é guardada e o que falta vai anexado no chat que você clicar, sem enviar. Tira o crachá do grupo.'),
            );
            bloco.append(segmentos);
            bloco.append(
              el(
                'div',
                memoria
                  ? 'O que falta vem anexado no chat que você clicar. Conversa nova num chat? ⋯ › histórico.'
                  : g.mestre
                    ? `Mestre: ★ ${g.mestre}`
                    : 'Sem mestre: dê o ★ pelo ⋯ de um chat.',
                'info',
              ),
            );

            const dele = doGrupo(g.chats);
            const chave = g.chats.join('|');
            const lista = document.createElement('details');
            lista.className = 'linhas';
            lista.open = linhasAbertas.has(chave);
            lista.addEventListener('toggle', () => {
              if (lista.open) linhasAbertas.add(chave);
              else linhasAbertas.delete(chave);
            });
            const pausadas = dele.filter((l) => l.estado === 'pausada').length;
            lista.append(el('summary', `Linhas (${dele.length}${pausadas > 0 ? `, ${pausadas} pausada${pausadas === 1 ? '' : 's'}` : ''})`));
            for (const l of dele) {
              const linha = el('div', '', `linha ${l.estado}`);
              const pausada = l.estado === 'pausada';
              linha.append(
                el('span', `${l.nomeA} — ${l.nomeB}`),
                botao(pausada ? 'retomar' : 'pausar', 'pequeno', () => void api.comando({ tipo: pausada ? 'retomar-linha' : 'pausar-linha', a: l.a, b: l.b }), pausada ? 'Volta a repassar' : 'Para de repassar; a conversa continua'),
                botao('desligar', 'pequeno desligar', () => void api.comando({ tipo: 'desligar', a: l.a, b: l.b }), 'Tira a linha; a próxima ligação ao mestre abre conversa nova'),
              );
              lista.append(linha);
            }
            bloco.append(lista);
            return bloco;
          })),
    );
  }

  function desenharTestes(estado: EstadoUi, testes: HTMLElement): void {
    const desligado = estado.testando || !estado.podeTestar;
    const linha = (texto: string, tipo: string, dica: string): HTMLElement => {
      const d = el('div', '', 'teste');
      const b = botao(texto, '', () => void api.comando({ tipo }));
      b.disabled = desligado;
      d.append(b, el('span', dica, 'dica'));
      return d;
    };
    const resultados = estado.testes.map((t) => {
      const ultimo = t.passos[t.passos.length - 1];
      const passou = ultimo !== undefined && ultimo.ok;
      const partes = [ultimo === undefined ? '' : passou ? 'ok' : `${ultimo.passo} falhou`, t.anexo === null ? '' : `anexo: ${t.anexo}`].filter((p) => p !== '');
      const r = el('div', `${t.rotulo}: ${partes.join(' · ')}`, ultimo === undefined || passou ? 'resultado ok' : 'resultado falhou');
      r.title = t.passos.map((p) => `${p.passo}: ${p.detalhe}`).join('\n');
      return r;
    });
    testes.replaceChildren(
      linha('Testar adaptadores', 'testar-adaptadores', 'gasta 1 mensagem por chat'),
      linha('Testar anexo', 'testar-anexo', 'não envia nada'),
      ...(estado.testando ? [el('p', 'Testando… o resultado sai aqui e no log.', 'vazio')] : resultados),
    );
  }

  function desenhar(estado: EstadoUi): void {
    const aviso = document.getElementById('aviso');
    const secaoFila = document.getElementById('sec-fila') as HTMLDetailsElement | null;
    const fila = document.getElementById('fila');
    const linhas = document.getElementById('linhas');
    const testes = document.getElementById('testes');
    if (!aviso || !secaoFila || !fila || !linhas || !testes) return;
    aviso.textContent = estado.aviso ?? '';
    desenharFila(estado, secaoFila, fila);
    desenharGrupos(estado, linhas);
    desenharTestes(estado, testes);
  }

  document.getElementById('fechar')?.addEventListener('click', () => void api.comando({ tipo: 'fechar-painel' }));
  api.aoMudar(desenhar);
  void api.pedirEstado().then(desenhar);
})();
