// A config: seções que abrem e fecham, com TODAS as opções da janela num lugar só. Aprovação (o texto
// exato de cada envio, aprovar e recusar), chats (abrir e tudo o que se faz num chat, as mesmas ações da
// barra de título e do ⋯), grupos e linhas (o modo de cada grupo; memória; pausar, retomar, desligar) e
// avançado (testes, arrumação, atalhos). Roda no navegador: sem
// import/export, e dentro de uma função pra não colidir com os nomes da mesa e da moldura, que compilam
// junto. Os tipos espelham src/janela/ipc.ts.
(() => {
  interface EnvioUi {
    id: string;
    tipo: string;
    destino: string;
    origem: string | null;
    sobre: string | null;
    texto: string;
    tokens: number;
  }
  interface LinhaUi {
    a: string;
    b: string;
    estado: 'ativa' | 'pausada';
    nomeA: string;
    nomeB: string;
  }
  interface GrupoUi {
    chats: string[];
    mestre: string | null;
    modo: 'agente' | 'memoria-unica';
    cor: string;
    nomeDaCor: string;
    chat: string;
    memoria: { trocas: number; texto: string } | null;
  }
  interface PassoUi {
    passo: string;
    ok: boolean;
    detalhe: string;
  }
  interface LuzUi {
    cor: 'verde' | 'vermelha' | 'cinza';
    faltando: string[];
  }
  interface ChatUi {
    id: string;
    ia: string;
    rotulo: string;
    cor: string | null;
    luz: LuzUi;
    visivel: boolean;
    maximizado: boolean;
    frente: boolean;
    mestre: boolean;
    memoria: boolean;
    podeCracha: boolean;
    podePassarContexto: boolean;
    temChatCompleto: boolean;
    lendoChatCompleto: boolean;
    modelo: { botao: string; atual: string | null; opcoes: string[] } | null;
    mexendoNoModelo: boolean;
    podeLigarCom: { id: string; rotulo: string }[];
  }
  interface TesteUi {
    rotulo: string;
    passos: PassoUi[];
    anexo: string | null;
    modelos: string | null;
  }
  interface EstadoUi {
    aba: 'aprovacao' | 'tarefas' | 'config';
    ias: { ia: string; nome: string }[];
    chats: ChatUi[];
    pendentes: EnvioUi[];
    linhas: LinhaUi[];
    grupos: GrupoUi[];
    aviso: string | null;
    modoDaJanela: 'delegar' | 'comparar';
    destinosDoComparar: string[];
    testando: boolean;
    podeTestar: boolean;
    testes: TesteUi[];
  }
  interface ApiDoPainel {
    pedirEstado(): Promise<EstadoUi>;
    comando(c: {
      tipo: string;
      id?: string;
      a?: string;
      b?: string;
      chat?: string;
      modo?: string;
      ia?: string;
      acao?: string;
      de?: string;
      para?: string;
      aba?: string;
      nome?: string;
    }): Promise<boolean>;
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
      case 'boletim':
        return `Pedido de boletim pra tarefa em ${e.destino}`;
      case 'boletim-do-coordenador':
        return `Pedido de boletim pro coordenador ${e.destino} (troca de crachá)`;
      case 'pacote-do-coordenador':
        return `Pacote do coordenador pra ${e.destino}`;
      case 'tarefa-nova':
        return `O coordenador ${e.origem ?? e.destino} quer criar uma tarefa`;
      default:
        return `${e.tipo} → ${e.destino}`;
    }
  }

  /** O que acontece ao aprovar: a maioria cola e envia; o pacote do coordenador só anexa; a tarefa nova só é criada. */
  function comoVai(e: EnvioUi): { custo: string; dica: string } {
    switch (e.tipo) {
      case 'pacote-do-coordenador':
        return {
          custo: `~${e.tokens} tokens; vai anexado na caixa de ${e.destino}, sem enviar:`,
          dica: `Anexa na caixa de ${e.destino}, sem enviar`,
        };
      case 'tarefa-nova':
        return {
          custo: 'Nada é enviado: aprovando, a janela cria esta tarefa (pode cair na fila).',
          dica: 'Cria a tarefa',
        };
      default:
        return { custo: `~${e.tokens} tokens; vai colado assim:`, dica: `Cola e envia em ${e.destino}` };
    }
  }

  /** As listas de linhas e as memórias que o Vitin deixou abertas (por grupo), pra o redesenho não fechar. */
  const linhasAbertas = new Set<string>();
  const memoriasAbertas = new Set<string>();
  /** Grupos em que o Vitin clicou "limpar" e falta confirmar (o segundo clique é que apaga). */
  const confirmandoLimpar = new Set<string>();

  /** Uma parte que abre e fecha e lembra se estava aberta. */
  function abreFecha(classe: string, titulo: string, abertas: Set<string>, chave: string): HTMLDetailsElement {
    const d = document.createElement('details');
    d.className = classe;
    d.open = abertas.has(chave);
    d.addEventListener('toggle', () => {
      if (d.open) abertas.add(chave);
      else abertas.delete(chave);
    });
    d.append(el('summary', titulo));
    return d;
  }

  /** Memória única: o texto guardado (o Gemini não abre o .txt anexado) e limpar, com confirmação. */
  function blocoDaMemoria(g: GrupoUi, chave: string, memoria: { trocas: number; texto: string }): HTMLDetailsElement {
    const n = memoria.trocas;
    const bloco = abreFecha(
      'memoria',
      `Memória (${n} troca${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'})`,
      memoriasAbertas,
      chave,
    );
    bloco.append(n === 0 ? el('p', 'Nada guardado ainda.', 'vazio') : el('pre', memoria.texto));
    const acoes = el('div', '', 'botoes');
    if (n > 0 && confirmandoLimpar.has(chave)) {
      acoes.append(
        el('span', `Apagar as ${n} troca${n === 1 ? '' : 's'}?`, 'pergunta'),
        botao('apagar', 'pequeno desligar', () => {
          confirmandoLimpar.delete(chave);
          void api.comando({ tipo: 'limpar-memoria', chat: g.chat });
        }),
        botao('cancelar', 'pequeno', () => {
          confirmandoLimpar.delete(chave);
          if (ultimoEstado !== null) desenhar(ultimoEstado);
        }),
      );
    } else if (n > 0) {
      acoes.append(
        botao(
          'copiar',
          'pequeno',
          () => void api.comando({ tipo: 'copiar-memoria', chat: g.chat }),
          'Copia o texto guardado, pra colar onde quiser',
        ),
        botao(
          'limpar memória',
          'pequeno',
          () => {
            confirmandoLimpar.add(chave);
            if (ultimoEstado !== null) desenhar(ultimoEstado);
          },
          'Apaga o que este grupo guardou: o próximo anexo começa do zero (pra testar outro contexto)',
        ),
      );
    }
    bloco.append(acoes);
    return bloco;
  }

  function desenharFila(estado: EstadoUi, fila: HTMLElement): void {
    const n = estado.pendentes.length;
    const contagem = document.getElementById('n-fila');
    if (contagem) contagem.textContent = n > 0 ? String(n) : '';
    fila.replaceChildren(
      ...(n === 0
        ? [el('p', 'Nada esperando o seu OK.', 'vazio')]
        : estado.pendentes.map((e) => {
            const card = el('div', '', 'envio');
            const como = comoVai(e);
            card.append(el('div', rota(e), 'rota'), el('div', como.custo, 'custo'), el('pre', e.texto));
            const bs = el('div', '', 'botoes');
            bs.append(
              botao('Aprovar', 'aprovar', () => void api.comando({ tipo: 'aprovar', id: e.id }), como.dica),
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
    const doGrupo = (chats: string[]): LinhaUi[] =>
      estado.linhas.filter((l) => chats.includes(l.nomeA) && chats.includes(l.nomeB));
    linhas.replaceChildren(
      ...(estado.grupos.length === 0
        ? [
            el(
              'p',
              'Nenhuma linha. Ligue dois chats em Chats › (um chat) › Ligar a, ou pelo ⋯ › ligar e "ligar aqui" no outro.',
              'vazio',
            ),
          ]
        : estado.grupos.map((g) => {
            const bloco = el('div', '', 'grupo');
            bloco.style.setProperty('--cor-grupo', g.cor);
            const titulo = el('div', '', 'nomes');
            titulo.append(el('span', `Grupo ${g.nomeDaCor}`, 'nome-do-grupo'), el('span', g.chats.join(' · ')));
            bloco.append(titulo);

            const memoria = g.modo === 'memoria-unica';
            const modo = (alvo: 'agente' | 'memoria-unica', texto: string, dica: string): HTMLButtonElement =>
              botao(
                texto,
                g.modo === alvo ? 'seg ativo' : 'seg',
                () => {
                  if (g.modo !== alvo) void api.comando({ tipo: 'modo-do-grupo', chat: g.chat, modo: alvo });
                },
                dica,
              );
            const segmentos = el('div', '', 'segmentos');
            segmentos.append(
              modo('agente', 'Agente', 'Delegar: um mestre (★) pede às outras, com o seu OK'),
              modo(
                'memoria-unica',
                'Memória única',
                'Os chats viram um só: cada troca é guardada e o que falta vai anexado no chat que você clicar, sem enviar. Tira o crachá do grupo.',
              ),
            );
            bloco.append(segmentos);
            bloco.append(
              el(
                'div',
                memoria
                  ? 'O que falta vem anexado no chat que você clicar. Conversa nova num chat? ⋯ › receber memória inteira.'
                  : g.mestre
                    ? `Mestre: ★ ${g.mestre}`
                    : 'Sem mestre: dê o ★ em Chats › (um chat) › Agente, ou pelo ⋯ do chat.',
                'info',
              ),
            );

            const dele = doGrupo(g.chats);
            const chave = g.chats.join('|');
            if (g.memoria !== null) bloco.append(blocoDaMemoria(g, chave, g.memoria));
            const pausadas = dele.filter((l) => l.estado === 'pausada').length;
            const lista = abreFecha(
              'linhas',
              `Linhas (${dele.length}${pausadas > 0 ? `, ${pausadas} pausada${pausadas === 1 ? '' : 's'}` : ''})`,
              linhasAbertas,
              chave,
            );
            for (const l of dele) {
              const linha = el('div', '', `linha ${l.estado}`);
              const pausada = l.estado === 'pausada';
              linha.append(
                el('span', `${l.nomeA} — ${l.nomeB}`),
                botao(
                  pausada ? 'retomar' : 'pausar',
                  'pequeno',
                  () => void api.comando({ tipo: pausada ? 'retomar-linha' : 'pausar-linha', a: l.a, b: l.b }),
                  pausada ? 'Volta a repassar' : 'Para de repassar; a conversa continua',
                ),
                botao(
                  'desligar',
                  'pequeno desligar',
                  () => void api.comando({ tipo: 'desligar', a: l.a, b: l.b }),
                  'Tira a linha; a próxima ligação ao mestre abre conversa nova',
                ),
              );
              lista.append(linha);
            }
            bloco.append(lista);
            return bloco;
          })),
    );
  }

  /** Os chats que o Vitin deixou abertos na lista, e quem ele escolheu pra ligar (o redesenho não perde). */
  const chatsAbertos = new Set<string>();
  const escolhaDeLigar = new Map<string, string>();
  const escolhaDeModelo = new Map<string, string>();

  /** O modelo do chat: ler o que o site oferece e escolher (a janela abre o seletor do site e clica). */
  function grupoDoModelo(c: ChatUi): HTMLElement {
    if (c.mexendoNoModelo) return grupoDeBotoes('Modelo', el('span', 'mexendo no seletor do site…', 'vazio'));
    const ler = botao(
      c.modelo === null ? 'ver modelos' : '↻',
      'pequeno',
      () => void api.comando({ tipo: 'ler-modelos', id: c.id }),
      'Abre o seletor de modelo do site, lê as opções e fecha (não envia nada)',
    );
    if (c.modelo === null) return grupoDeBotoes('Modelo', ler);
    const m = c.modelo;
    const select = document.createElement('select');
    for (const nome of m.opcoes) {
      const opcao = document.createElement('option');
      opcao.value = nome;
      opcao.textContent = nome;
      select.append(opcao);
    }
    const escolhido = escolhaDeModelo.get(c.id) ?? m.atual ?? '';
    if (m.opcoes.includes(escolhido)) select.value = escolhido;
    select.addEventListener('change', () => escolhaDeModelo.set(c.id, select.value));
    const usar = botao(
      'usar',
      'pequeno',
      () => void api.comando({ tipo: 'escolher-modelo', id: c.id, nome: select.value }),
      'Escolhe esse modelo no site',
    );
    return grupoDeBotoes('Modelo', el('span', `agora: ${m.atual ?? m.botao}`, 'dica'), select, usar, ler);
  }

  /** Um título curto na frente e os botões ao lado; quando quebram linha, continuam alinhados. */
  function grupoDeBotoes(titulo: string, ...itens: HTMLElement[]): HTMLElement {
    const g = el('div', '', 'grupo-de-botoes');
    const lado = el('div', '', 'itens');
    lado.append(...itens);
    g.append(el('span', titulo, 'titulo'), lado);
    return g;
  }

  function desenharChats(estado: EstadoUi, lista: HTMLElement): void {
    // Escolhendo com quem ligar: redesenhar agora fecharia a lista de opções na mão dele.
    if (document.activeElement instanceof HTMLSelectElement && lista.contains(document.activeElement)) return;
    const n = document.getElementById('n-chats');
    if (n) n.textContent = `(${estado.chats.length})`;
    const abrir = grupoDeBotoes(
      'Abrir',
      ...estado.ias.map(({ ia, nome }) =>
        botao(
          `+ ${nome}`,
          'pequeno',
          () => void api.comando({ tipo: 'adicionar-chat', ia }),
          `Abrir mais um chat do ${nome}`,
        ),
      ),
    );
    const linhas = estado.chats.map((c) => {
      const d = abreFecha('chat', '', chatsAbertos, c.id);
      d.classList.add(c.ia);
      const resumo = d.querySelector('summary');
      if (resumo) {
        const selos = [
          !c.visivel ? 'escondido' : '',
          c.maximizado ? 'maximizado' : '',
          c.mestre ? '★ mestre' : '',
          c.memoria ? 'memória' : '',
          c.luz.cor === 'vermelha' ? `falta: ${c.luz.faltando.join(', ')}` : '',
        ].filter((t) => t !== '');
        resumo.append(el('span', '', `luz ${c.luz.cor}`), el('span', c.rotulo, `nome ${c.ia}`));
        if (c.cor !== null) {
          const bolinha = el('span', '', 'bolinha-grupo');
          bolinha.style.setProperty('--cor-grupo', c.cor);
          bolinha.title = 'A cor do grupo dele';
          resumo.append(bolinha);
        }
        resumo.append(el('span', selos.join(' · '), 'selos'));
      }
      const acao = (texto: string, a: string, dica: string, classe = 'pequeno'): HTMLButtonElement =>
        botao(texto, classe, () => void api.comando({ tipo: 'chat', id: c.id, acao: a }), dica);
      d.append(
        grupoDeBotoes(
          'Janela',
          acao(
            c.visivel ? 'trazer pra frente' : 'mostrar',
            'mostrar',
            c.visivel ? 'Põe este chat na frente dos outros' : 'Mostra de novo (escondido continua gastando RAM)',
          ),
          ...(c.visivel
            ? [
                acao(
                  'esconder',
                  'esconder',
                  'Some da mesa, mas continua aberto (gastando RAM); volta pela ficha na barra',
                ),
              ]
            : []),
          acao(
            c.maximizado ? 'restaurar' : 'maximizar',
            'maximizar',
            c.maximizado
              ? 'Volta pro tamanho e lugar de antes'
              : 'Ocupa a janela toda (ou dois toques na barra de título)',
          ),
          acao(
            'fechar',
            'fechar',
            'Fecha o chat e libera a RAM (na próxima abertura ele não volta)',
            'pequeno desligar',
          ),
        ),
      );
      if (c.podeLigarCom.length > 0) {
        const select = document.createElement('select');
        for (const o of c.podeLigarCom) {
          const opcao = document.createElement('option');
          opcao.value = o.id;
          opcao.textContent = o.rotulo;
          select.append(opcao);
        }
        const escolhido = escolhaDeLigar.get(c.id);
        if (escolhido !== undefined && c.podeLigarCom.some((o) => o.id === escolhido)) select.value = escolhido;
        select.addEventListener('change', () => escolhaDeLigar.set(c.id, select.value));
        d.append(
          grupoDeBotoes(
            'Ligar a',
            select,
            botao(
              'ligar',
              'pequeno',
              () => void api.comando({ tipo: 'ligar', de: c.id, para: select.value }),
              'Liga os dois por uma linha (é o mesmo que ⋯ › ligar e "ligar aqui")',
            ),
          ),
        );
      } else d.append(grupoDeBotoes('Ligar a', el('span', 'já está ligado a todos os chats abertos', 'vazio')));
      if (c.mestre) d.append(grupoDeBotoes('Agente', el('span', 'é o mestre do grupo (★)', 'vazio')));
      else if (c.podeCracha || c.podePassarContexto) {
        d.append(
          grupoDeBotoes(
            'Agente',
            ...(c.podeCracha
              ? [acao('★ dar o crachá', 'cracha', 'Este chat vira o mestre do grupo: é quem pede às outras')]
              : []),
            ...(c.podePassarContexto
              ? [
                  acao(
                    'passar contexto',
                    'passar-contexto',
                    'O mestre escreve pra este chat o contexto da conversa dele (você aprova antes de ir)',
                  ),
                ]
              : []),
          ),
        );
      }
      const completo = acao(
        c.lendoChatCompleto ? 'lendo…' : 'chat completo',
        'chat-completo',
        'Lê o chat inteiro (a página rola até o começo e volta) e copia, pra colar onde quiser; em memória única, também guarda na memória do grupo',
      );
      completo.disabled = c.lendoChatCompleto;
      d.append(grupoDoModelo(c));
      d.append(
        grupoDeBotoes(
          'Conversa',
          completo,
          ...(c.temChatCompleto
            ? [
                acao(
                  'copiar de novo',
                  'copiar-de-novo',
                  'Copia de novo o último chat completo lido, sem ler tudo outra vez',
                ),
              ]
            : []),
        ),
      );
      if (c.memoria) {
        d.append(
          grupoDeBotoes(
            'Memória',
            acao(
              'receber memória inteira',
              'receber-memoria',
              'Da memória pro chat: anexa aqui tudo o que o grupo guardou, sem enviar',
            ),
          ),
        );
      }
      return d;
    });
    lista.replaceChildren(abrir, ...(linhas.length === 0 ? [el('p', 'Nenhum chat aberto.', 'vazio')] : linhas));
  }

  /** Comparar: liga o modo; a caixa fica embaixo da janela, visível enquanto o Vitin compara. */
  function desenharComparar(estado: EstadoUi, secao: HTMLElement): void {
    const modo = document.getElementById('modo-janela');
    if (modo) modo.textContent = estado.modoDaJanela === 'comparar' ? '(ligado)' : '';
    const opcao = (alvo: 'delegar' | 'comparar', texto: string, dica: string): HTMLButtonElement =>
      botao(
        texto,
        estado.modoDaJanela === alvo ? 'seg ativo' : 'seg',
        () => {
          if (estado.modoDaJanela !== alvo) void api.comando({ tipo: 'modo-da-janela', modo: alvo });
        },
        dica,
      );
    const segmentos = el('div', '', 'segmentos');
    segmentos.append(
      opcao('delegar', 'Delegar', 'O modo principal: o mestre (★) de cada grupo pede às outras, com o seu OK'),
      opcao('comparar', 'Comparar', 'Uma caixa embaixo da janela manda o mesmo texto pra todos os chats ligados'),
    );
    secao.replaceChildren(
      grupoDeBotoes('Modo', segmentos),
      el(
        'p',
        estado.modoDaJanela === 'comparar'
          ? estado.destinosDoComparar.length === 0
            ? 'A caixa está embaixo da janela, mas nenhum chat está ligado: ligue chats pra comparar.'
            : `A caixa está embaixo da janela e vai pra: ${estado.destinosDoComparar.join(', ')}. O que você escreve na caixa de cada IA fica só nela.`
          : 'Ligado, aparece uma caixa embaixo da janela: escreva uma vez e vai pra todos os chats ligados (fora os de memória única).',
        'dica',
      ),
    );
  }

  /** Avançado: o que se usa pouco, mas tem que dar pra achar. */
  let confirmandoEsquecer = false;
  function desenharAvancado(estado: EstadoUi, avancado: HTMLElement): void {
    const desligado = estado.testando || !estado.podeTestar;
    const teste = (texto: string, tipo: string, dica: string): HTMLElement => {
      const b = botao(texto, 'pequeno', () => void api.comando({ tipo }));
      b.disabled = desligado;
      return grupoDeBotoes('', b, el('span', dica, 'dica'));
    };
    const resultados = estado.testes.map((t) => {
      const ultimo = t.passos[t.passos.length - 1];
      const passou = ultimo !== undefined && ultimo.ok;
      const partes = [
        ultimo === undefined ? '' : passou ? 'ok' : `${ultimo.passo} falhou`,
        t.anexo === null ? '' : `anexo: ${t.anexo}`,
        t.modelos === null ? '' : `modelos: ${t.modelos}`,
      ].filter((p) => p !== '');
      const r = el(
        'div',
        `${t.rotulo}: ${partes.join(' · ')}`,
        ultimo === undefined || passou ? 'resultado ok' : 'resultado falhou',
      );
      r.title = t.passos.map((p) => `${p.passo}: ${p.detalhe}`).join('\n');
      return r;
    });
    const esquecer = confirmandoEsquecer
      ? grupoDeBotoes(
          '',
          el('span', 'Na próxima abertura, um chat de cada IA. Esquecer?', 'pergunta'),
          botao('esquecer', 'pequeno desligar', () => {
            confirmandoEsquecer = false;
            void api.comando({ tipo: 'esquecer-arrumacao' });
          }),
          botao('cancelar', 'pequeno', () => {
            confirmandoEsquecer = false;
            if (ultimoEstado !== null) desenhar(ultimoEstado);
          }),
        )
      : grupoDeBotoes(
          '',
          botao(
            'esquecer a arrumação salva',
            'pequeno',
            () => {
              confirmandoEsquecer = true;
              if (ultimoEstado !== null) desenhar(ultimoEstado);
            },
            'A janela reabre os chats como você deixou; isto volta pra arrumação de partida',
          ),
        );
    const atalhos = el('ul', '', 'atalhos');
    for (const t of [
      'Dois toques na barra de título: maximizar ou restaurar.',
      'Arrastar pela barra de título move; pelas bordas e cantos, muda o tamanho.',
      'O ⋯ de cada chat tem as mesmas ações da seção Chats daqui.',
      'No modo comparar, Ctrl+Enter na caixa de baixo envia pra todos os chats ligados.',
      'Clicar num chat do grupo em memória única anexa o que ele ainda não viu (sem enviar).',
      'Esc fecha o + da barra e o ⋯ dos chats.',
    ])
      atalhos.append(el('li', t));
    avancado.replaceChildren(
      el('h3', 'Testes'),
      teste('Testar adaptadores', 'testar-adaptadores', 'gasta 1 mensagem por chat'),
      teste('Testar anexo', 'testar-anexo', 'não envia nada'),
      teste('Medir modelos', 'medir-modelos', 'abre e fecha o seletor de modelo de cada chat; não envia nada'),
      ...(estado.testando ? [el('p', 'Testando… o resultado sai aqui e no log.', 'vazio')] : resultados),
      el('h3', 'Arrumação'),
      el('p', 'A janela lembra os chats abertos, o lugar de cada um, as linhas e os grupos em memória única.', 'dica'),
      esquecer,
      el('h3', 'Atalhos'),
      atalhos,
    );
  }

  let ultimoEstado: EstadoUi | null = null;

  function desenhar(estado: EstadoUi): void {
    ultimoEstado = estado;
    const aviso = document.getElementById('aviso');
    const fila = document.getElementById('fila');
    const chats = document.getElementById('chats');
    const linhas = document.getElementById('linhas');
    const avancado = document.getElementById('avancado');
    const comparar = document.getElementById('comparar');
    if (!aviso || !fila || !chats || !linhas || !avancado || !comparar) return;
    aviso.textContent = estado.aviso ?? '';
    // Três abas: a Aprovação (só a fila), as Tarefas (v2, desenhadas por painel-tarefas.ts) e a Config (o resto).
    // Na aba Tarefas o body ganha a classe "tarefas": é ela que liga a paleta suave (só lá).
    document.body.classList.toggle('tarefas', estado.aba === 'tarefas');
    for (const aba of ['aprovacao', 'tarefas', 'config'] as const) {
      document.getElementById(`aba-${aba}`)?.classList.toggle('ativa', estado.aba === aba);
      const pagina = document.getElementById(`pagina-${aba}`);
      if (pagina) pagina.hidden = estado.aba !== aba;
    }
    desenharFila(estado, fila);
    desenharChats(estado, chats);
    desenharGrupos(estado, linhas);
    desenharComparar(estado, comparar);
    desenharAvancado(estado, avancado);
  }

  document.getElementById('fechar')?.addEventListener('click', () => void api.comando({ tipo: 'fechar-painel' }));
  const lerCoordenador = document.getElementById('ler-coordenador') as HTMLButtonElement | null;
  lerCoordenador?.addEventListener('click', () => {
    if (lerCoordenador.disabled) return;
    lerCoordenador.disabled = true;
    lerCoordenador.textContent = 'Lendo…';
    void api
      .comando({ tipo: 'ler-coordenador' })
      .catch(() => {
        lerCoordenador.title = 'Não consegui ler o coordenador. Tente de novo.';
      })
      .finally(() => {
        lerCoordenador.disabled = false;
        lerCoordenador.textContent = 'Ler agora';
      });
  });
  document
    .getElementById('aba-aprovacao')
    ?.addEventListener('click', () => void api.comando({ tipo: 'aba', aba: 'aprovacao' }));
  document
    .getElementById('aba-tarefas')
    ?.addEventListener('click', () => void api.comando({ tipo: 'aba', aba: 'tarefas' }));
  document
    .getElementById('aba-config')
    ?.addEventListener('click', () => void api.comando({ tipo: 'aba', aba: 'config' }));
  api.aoMudar(desenhar);
  void api.pedirEstado().then(desenhar);
})();
