// A moldura de um chat: barra de título (arrastar) e bordas (redimensionar). Roda no navegador: sem
// import/export, e dentro de uma função pra não colidir com os nomes da mesa (ui.ts), que compila
// junto. Os tipos espelham src/janela/ipc.ts e src/janela/mesa.ts.
(() => {
  interface LadosUi {
    cima: boolean;
    baixo: boolean;
    esquerda: boolean;
    direita: boolean;
  }
  interface EstadoUi {
    rotulo: string;
    ia: string;
    frente: boolean;
    mestre: boolean;
    ligado: boolean;
    memoria: boolean;
    maximizado: boolean;
    podePassarContexto: boolean;
    temChatCompleto: boolean;
    grupo: { cor: string; nome: string; modo: 'agente' | 'memoria-unica' } | null;
    plugues: { lado: 'esquerda' | 'direita' | 'cima' | 'baixo'; pos: number; cor: string; pausada: boolean }[];
    ligacao: 'nenhum' | 'origem' | 'pode-receber' | 'ja-ligado';
    luz: { cor: 'verde' | 'vermelha' | 'cinza'; faltando: string[] };
    alturaTitulo: number;
    borda: number;
  }
  interface ApiDaMoldura {
    pedirEstado(): Promise<EstadoUi>;
    comando(c: { tipo: string; lados?: LadosUi; dx?: number; dy?: number; modo?: string }): Promise<boolean>;
    aoMudar(cb: (e: EstadoUi) => void): void;
  }
  const api = (window as unknown as { moldura: ApiDaMoldura }).moldura;

  /** Os cantos pegam um pouco mais que a borda, pra ser fácil acertar. */
  const CANTO = 16;
  let medidas = { alturaTitulo: 30, borda: 6 };

  /** O que um aperto nesse ponto faz: puxar lados, arrastar (nenhum lado) ou nada (null). */
  function ladosEm(x: number, y: number): LadosUi | null {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const perto = Math.max(medidas.borda, 4);
    const cantoE = x < CANTO;
    const cantoD = x >= w - CANTO;
    const cantoC = y < CANTO;
    const cantoB = y >= h - CANTO;
    if ((cantoE || cantoD) && (cantoC || cantoB))
      return { esquerda: cantoE, direita: cantoD, cima: cantoC, baixo: cantoB };
    const l = { esquerda: x < perto, direita: x >= w - perto, cima: y < perto, baixo: y >= h - perto };
    if (l.esquerda || l.direita || l.cima || l.baixo) return l;
    if (y < medidas.alturaTitulo) return { esquerda: false, direita: false, cima: false, baixo: false };
    return null;
  }

  function cursorDe(l: LadosUi | null): string {
    if (l === null) return 'default';
    const v = l.cima ? 'n' : l.baixo ? 's' : '';
    const hz = l.esquerda ? 'w' : l.direita ? 'e' : '';
    if (v === '' && hz === '') return 'move';
    if (v === '' || hz === '') return v === '' ? 'ew-resize' : 'ns-resize';
    return (v === 'n') === (hz === 'w') ? 'nwse-resize' : 'nesw-resize';
  }

  // ---------- gesto: arrastar ou redimensionar ----------
  // O deslocamento vai somado desde o aperto (a mesa calcula a partir do quadro do começo) e no
  // máximo uma vez por quadro de tela. A página que recebeu o aperto continua recebendo o mouse
  // até soltar, mesmo com o cursor em cima de outro chat (medido no Electron 45).
  let gesto: { lados: LadosUi; x0: number; y0: number } | null = null;
  let pendente: { dx: number; dy: number } | null = null;
  let agendado = false;

  function mandarPendente(): void {
    agendado = false;
    if (gesto === null || pendente === null) return;
    void api.comando({ tipo: 'gesto', lados: gesto.lados, dx: pendente.dx, dy: pendente.dy });
    pendente = null;
  }

  function terminar(): void {
    if (gesto === null) return;
    mandarPendente();
    gesto = null;
    void api.comando({ tipo: 'gesto-fim' });
  }

  // Dois toques na barra de título maximizam ou restauram, como numa janela do sistema. É contado aqui, e
  // não pelo dblclick: com o ponteiro capturado pro arrasto, o dblclick vai pro body e não passa pela barra.
  const DOIS_TOQUES_MS = 400;
  let toque = { quando: -Infinity, x: 0, y: 0 };
  function segundoToque(e: PointerEvent): boolean {
    const perto = Math.abs(e.clientX - toque.x) < 6 && Math.abs(e.clientY - toque.y) < 6;
    const segundo = e.timeStamp - toque.quando < DOIS_TOQUES_MS && perto;
    toque = segundo ? { quando: -Infinity, x: 0, y: 0 } : { quando: e.timeStamp, x: e.clientX, y: e.clientY };
    return segundo;
  }

  document.body.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
    const lados = ladosEm(e.clientX, e.clientY);
    if (lados === null) return;
    const naBarra = !lados.cima && !lados.baixo && !lados.esquerda && !lados.direita;
    if (naBarra && segundoToque(e)) {
      e.preventDefault();
      void api.comando({ tipo: 'maximizar' });
      return;
    }
    e.preventDefault();
    document.body.setPointerCapture(e.pointerId);
    gesto = { lados, x0: e.screenX, y0: e.screenY };
    void api.comando({ tipo: 'gesto-inicio' });
  });

  document.body.addEventListener('pointermove', (e) => {
    if (gesto === null) {
      document.body.style.cursor = cursorDe(ladosEm(e.clientX, e.clientY));
      return;
    }
    pendente = { dx: e.screenX - gesto.x0, dy: e.screenY - gesto.y0 };
    if (!agendado) {
      agendado = true;
      requestAnimationFrame(mandarPendente);
    }
  });

  for (const fim of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    document.body.addEventListener(fim, terminar);

  // O "⋯" abre ali mesmo, na barra de título, as ações que não precisam ficar à vista. Escolher uma fecha.
  let menuAberto = false;
  let ultimo: EstadoUi | null = null;
  const redesenhar = (): void => {
    if (ultimo !== null) desenhar(ultimo);
  };
  document.getElementById('mais')?.addEventListener('click', () => {
    menuAberto = !menuAberto;
    redesenhar();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuAberto) {
      menuAberto = false;
      redesenhar();
    }
  });
  const doMenu = (id: string, tipo: string): void => {
    document.getElementById(id)?.addEventListener('click', () => {
      menuAberto = false;
      redesenhar();
      void api.comando({ tipo });
    });
  };
  doMenu('ligar', 'ligar');
  doMenu('cracha', 'cracha');
  doMenu('contexto', 'passar-contexto');
  doMenu('receber', 'receber-memoria');
  doMenu('completo', 'chat-completo');
  doMenu('copiar', 'copiar-de-novo');
  // A chave agente | memória: troca o modo do grupo inteiro deste chat.
  for (const b of document.querySelectorAll<HTMLButtonElement>('#modo button')) {
    b.addEventListener('click', () => {
      if (!b.classList.contains('ativo')) void api.comando({ tipo: 'modo-do-grupo', modo: b.dataset['modo'] ?? '' });
    });
  }

  const ao = (id: string, tipo: string): void => {
    document.getElementById(id)?.addEventListener('click', () => void api.comando({ tipo }));
  };
  ao('esconder', 'esconder');
  ao('maximizar', 'maximizar');

  ao('fechar', 'fechar');
  ao('ligar-aqui', 'ligar-aqui');
  ao('cancelar', 'cancelar-ligar');

  function mostrarSe(id: string, visivel: boolean): HTMLElement | null {
    const e = document.getElementById(id);
    if (e) e.hidden = !visivel;
    return e;
  }

  // ---------- desenho ----------
  function desenhar(e: EstadoUi): void {
    ultimo = e;
    medidas = { alturaTitulo: e.alturaTitulo, borda: e.borda };
    const raiz = document.documentElement.style;
    raiz.setProperty('--altura-titulo', `${e.alturaTitulo}px`);
    raiz.setProperty('--largura-borda', `${e.borda}px`);
    const papel = e.ligacao === 'origem' ? ' origem' : e.ligacao === 'pode-receber' ? ' recebendo' : '';
    // Durante uma ligação o menu fecha: só os botões da ligação importam.
    if (e.ligacao !== 'nenhum') menuAberto = false;
    document.body.className = `${e.ia}${e.frente ? ' frente' : ''}${papel}${menuAberto ? ' menu' : ''}${e.grupo === null ? '' : ' em-grupo'}`;
    if (e.grupo !== null) {
      raiz.setProperty('--cor-grupo', e.grupo.cor);
      document.body.title = `Grupo ${e.grupo.nome}`;
    } else document.body.title = '';
    mostrarSe('mestre', e.mestre);
    mostrarSe('modo', e.grupo !== null);
    for (const b of document.querySelectorAll<HTMLButtonElement>('#modo button'))
      b.classList.toggle('ativo', b.dataset['modo'] === e.grupo?.modo);
    // Os plugues das linhas, na borda virada pro outro chat (o cabo sai dali, pela mesa).
    const plugues = document.getElementById('plugues');
    if (plugues) {
      plugues.replaceChildren(
        ...e.plugues.map((p) => {
          const d = document.createElement('div');
          d.className = `plugue ${p.lado}${p.pausada ? ' pausada' : ''}`;
          d.style.setProperty('--cor', p.cor);
          d.style.setProperty('--pos', `${p.pos}px`);
          return d;
        }),
      );
    }
    const max = document.getElementById('maximizar');
    if (max) {
      max.textContent = e.maximizado ? '❐' : '▢';
      max.title = e.maximizado
        ? 'Restaurar o tamanho (ou dois cliques na barra de título)'
        : 'Maximizar: ocupar a janela toda (ou dois cliques na barra de título)';
    }
    mostrarSe('acoes', menuAberto);
    mostrarSe('mais', e.ligacao === 'nenhum')?.classList.toggle('ativo', menuAberto);
    mostrarSe('cancelar', e.ligacao === 'origem');
    const aqui = mostrarSe(
      'ligar-aqui',
      e.ligacao === 'pode-receber' || e.ligacao === 'ja-ligado',
    ) as HTMLButtonElement | null;
    if (aqui) {
      aqui.disabled = e.ligacao === 'ja-ligado';
      aqui.textContent = e.ligacao === 'ja-ligado' ? 'já ligado' : 'ligar aqui';
    }
    // Só quem tem linha pode ser mestre; quem já é não precisa do botão; na memória única não tem crachá.
    mostrarSe('cracha', e.ligado && !e.mestre && !e.memoria);
    mostrarSe('contexto', e.podePassarContexto);
    mostrarSe('receber', e.memoria);
    mostrarSe('copiar', e.temChatCompleto);
    const rotulo = document.getElementById('rotulo');
    const luz = document.getElementById('luz');
    const falta = document.getElementById('falta');
    // Sempre textContent: nada que vem do estado vira HTML.
    if (rotulo) rotulo.textContent = e.rotulo;
    if (luz) {
      luz.className = `luz ${e.luz.cor}`;
      luz.title = e.luz.cor === 'vermelha' ? `Falta: ${e.luz.faltando.join(', ')}` : e.luz.cor;
    }
    if (falta) falta.textContent = e.luz.cor === 'vermelha' ? e.luz.faltando.join(', ') : '';
    document.title = e.rotulo;
  }

  api.aoMudar(desenhar);
  void api.pedirEstado().then(desenhar);
})();
