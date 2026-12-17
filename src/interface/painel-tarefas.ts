// A aba Tarefas do painel (v2): lista, criar tarefa, boletim da tarefa, coordenador e as telas vazia e de erro,
// como no mockup de docs/design/. Roda no navegador: sem import/export, e dentro de uma função pra não colidir com os
// nomes do painel.ts, que compila junto. Os tipos espelham src/janela/ipc.ts.
// Texto que veio de IA (os boletins) entra sempre por textContent, nunca como HTML.
(() => {
  type EstadoDaTarefaUi = 'na-fila' | 'rodando' | 'aguardando' | 'travou' | 'pronta';
  type CampoUi = 'pedido' | 'entregue' | 'falta';
  interface ParteDaIaUi {
    pedido: string;
    entregue: string;
    falta: string;
  }
  interface BoletimUi {
    numero: number;
    feitoNaTroca: number;
    feitoEm: number;
    ia: ParteDaIaUi;
    cortados: CampoUi[];
  }
  interface AvisoUi {
    tipo: 'adaptador' | 'login' | 'boletim-ausente';
    detalhe: string | null;
  }
  interface TarefaUi {
    id: string;
    ia: string;
    modelo: string;
    forca: string;
    pedidoInicial: string;
    endereco: string | null;
    estado: EstadoDaTarefaUi;
    estadoDesde: number;
    trocas: number;
    criadaEm: number;
    chatAberto: boolean;
    vistaEm: number | null;
    titulo: string;
    posicaoNaFila: number | null;
    boletins: BoletimUi[];
    desatualizado: { feitoNaTroca: number; trocas: number } | null;
    podePedirBoletim: boolean;
    boletimPedido: boolean;
    fechaQuandoParar: boolean;
    discorda: boolean;
    avisos: AvisoUi[];
  }
  interface OpcoesDaIaUi {
    ia: string;
    nome: string;
    modelos: string[];
    forcas: string[];
  }
  type CampoDoCoordenadorUi = 'plano' | 'prioridades' | 'perguntas';
  interface DecisaoUi {
    numero: number;
    em: number;
    decisao: 'aprovado' | 'recusado';
    oQue: string;
  }
  interface CoordenadorUi {
    chat: { id: string; rotulo: string; ia: string } | null;
    objetivo: string;
    limiteDoObjetivo: number;
    limiteDoCampo: number;
    ultimoBoletim: {
      numero: number;
      feitoEm: number;
      por: string;
      coordenador: Record<CampoDoCoordenadorUi, string>;
    } | null;
    troca: { de: string | null; para: string; fase: 'boletim' | 'esperando-boletim' | 'pacote' } | null;
    temNovidade: boolean;
    candidatos: { id: string; rotulo: string }[];
    registro: DecisaoUi[];
    decisoes: number;
  }
  interface TarefasUi {
    agora: number;
    limite: number | null;
    limiteDoCampo: number;
    opcoes: OpcoesDaIaUi[];
    tarefas: TarefaUi[];
    erro: string | null;
    coordenador?: CoordenadorUi;
  }
  interface EstadoUi {
    aba: 'aprovacao' | 'tarefas' | 'config';
    tarefas?: TarefasUi;
  }
  interface ApiDoPainel {
    pedirEstado(): Promise<EstadoUi>;
    tarefas(c: Record<string, unknown>): Promise<unknown>;
    aoMudar(cb: (e: EstadoUi) => void): void;
  }
  const api = (window as unknown as { painel: ApiDoPainel }).painel;
  const raiz = document.getElementById('pagina-tarefas');
  if (!raiz) return;

  // ---------- pedaços pequenos ----------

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

  const ESTADOS: Record<EstadoDaTarefaUi, { icone: string; texto: string; classe: string; ordem: number }> = {
    travou: { icone: '⚠︎', texto: 'Travou', classe: 'travou', ordem: 0 },
    aguardando: { icone: '✎︎', texto: 'Aguardando você', classe: 'aguardando', ordem: 1 },
    rodando: { icone: '▶︎', texto: 'Rodando', classe: 'rodando', ordem: 2 },
    'na-fila': { icone: '◷︎', texto: 'Na fila', classe: 'fila', ordem: 3 },
    pronta: { icone: '✓︎', texto: 'Pronta', classe: 'pronta', ordem: 4 },
  };

  /** Estado é sempre ícone + texto, nunca só cor. */
  function estadoEl(estado: EstadoDaTarefaUi, grande = false): HTMLElement {
    const m = ESTADOS[estado];
    const e = el('span', '', `estado ${m.classe}${grande ? ' grande' : ''}`);
    const icone = el('span', m.icone, 'icone');
    icone.setAttribute('aria-hidden', 'true');
    e.append(icone, document.createTextNode(m.texto));
    return e;
  }

  const SELOS: Record<string, string> = { claude: 'CLA', chatgpt: 'GPT', gemini: 'GEM' };

  /** A IA é sempre um selo neutro de três letras: a cor fica só pros estados. */
  function iaEl(ia: string, nome: string): HTMLElement {
    const e = el('span', '', 'ia');
    const selo = el('span', SELOS[ia] ?? ia.slice(0, 3).toUpperCase(), 'selo');
    selo.title = nome;
    e.append(selo, document.createTextNode(nome));
    return e;
  }

  function duracao(ms: number): string {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 5) return s % 60 === 0 ? `${m} min` : `${m} min ${s % 60} s`;
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`;
  }

  const hora = (ts: number): string => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  /** "hoje, 14:02", "ontem, 18:40" ou "12/12, 09:15". */
  function dataEHora(ts: number, agora: number): string {
    const d = new Date(ts);
    const hoje = new Date(agora);
    const dia = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dias = Math.round((dia(hoje) - dia(d)) / 86_400_000);
    if (dias === 0) return `hoje, ${hora(ts)}`;
    if (dias === 1) return `ontem, ${hora(ts)}`;
    return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hora(ts)}`;
  }

  const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

  // ---------- o que a tela lembra entre um redesenho e outro ----------

  type Vista = { tipo: 'lista' } | { tipo: 'nova' } | { tipo: 'tarefa'; id: string } | { tipo: 'coordenador' };
  type Filtro = 'todas' | 'voce' | 'rodando' | 'fila' | 'prontas';
  let vista: Vista = { tipo: 'lista' };
  let filtro: Filtro = 'todas';
  const rascunho = { ia: '', modelo: '', forca: '', pedido: '' };
  /** O objetivo que o Vitin está escrevendo e ainda não guardou; null = mostra o guardado. */
  let rascunhoDoObjetivo: string | null = null;
  /** O chat escolhido pra receber o crachá de coordenador. */
  let candidatoEscolhido = '';
  /** Por que o último comando não deu certo (a tela mostra no topo). */
  let falha: string | null = null;
  let detalheDoErro = false;
  let ultimo: EstadoUi | null = null;

  /** Quem rola é a página inteira (o overflow do body passa pro documento). */
  const quemRola = (): Element => document.scrollingElement ?? document.documentElement;

  function redesenhar(): void {
    if (ultimo !== null) desenhar(ultimo);
  }

  function ir(v: Vista): void {
    vista = v;
    falha = null;
    redesenhar();
    // Tela nova começa no topo.
    quemRola().scrollTop = 0;
  }

  /** Manda um comando da aba Tarefas. Se a janela recusa, a tela mostra o porquê em vez de fingir. */
  async function enviar(c: Record<string, unknown>): Promise<boolean> {
    try {
      const r = await api.tarefas(c);
      if (r === true) {
        falha = null;
        return true;
      }
      // O main devolve true ou o motivo em texto.
      falha = typeof r === 'string' && r.trim() !== '' ? r : 'A janela recusou o comando.';
    } catch {
      falha = 'A janela não tratou o comando.';
    }
    redesenhar();
    return false;
  }

  function avisoDeFalha(): HTMLElement[] {
    if (falha === null) return [];
    return [aviso('erro', '⚠︎', 'Não deu certo.', ` ${falha}`)];
  }

  /** Uma caixa de aviso: ícone, uma frase em destaque e o resto; os botões entram em `acoes`. */
  function aviso(
    tipo: 'padrao' | 'erro' | 'ok' | 'neutro',
    icone: string,
    quem: string,
    texto: string,
    acoes: HTMLElement[] = [],
  ): HTMLElement {
    const a = el('div', '', tipo === 'padrao' ? 'aviso' : `aviso ${tipo}`);
    const i = el('span', icone, 'icone');
    i.setAttribute('aria-hidden', 'true');
    const corpo = el('div');
    const p = el('p');
    p.append(el('span', quem, 'quem'), document.createTextNode(texto));
    corpo.append(p);
    if (acoes.length > 0) {
      const bs = el('div', '', 'botoes');
      bs.append(...acoes);
      corpo.append(bs);
    }
    a.append(i, corpo);
    return a;
  }

  // ---------- lista ----------

  const FILTROS: readonly { id: Filtro; texto: string; vale: (t: TarefaUi) => boolean }[] = [
    { id: 'todas', texto: 'Todas', vale: () => true },
    { id: 'voce', texto: 'Precisam de você', vale: (t) => t.estado === 'travou' || t.estado === 'aguardando' },
    { id: 'rodando', texto: 'Rodando', vale: (t) => t.estado === 'rodando' },
    { id: 'fila', texto: 'Na fila', vale: (t) => t.estado === 'na-fila' },
    { id: 'prontas', texto: 'Prontas', vale: (t) => t.estado === 'pronta' },
  ];

  /** Quem precisa de você vem primeiro: travou, aguardando, rodando, na fila (na ordem da fila), prontas. */
  function ordenar(tarefas: readonly TarefaUi[]): TarefaUi[] {
    return tarefas
      .map((t, i) => ({ t, i }))
      .sort(
        (a, b) =>
          ESTADOS[a.t.estado].ordem - ESTADOS[b.t.estado].ordem ||
          (a.t.posicaoNaFila ?? 0) - (b.t.posicaoNaFila ?? 0) ||
          a.i - b.i,
      )
      .map((x) => x.t);
  }

  /** A linha de "o que importa agora" do cartão. */
  function detalheDoCartao(t: TarefaUi, agora: number): { texto: string; classe: string } {
    const ha = duracao(agora - t.estadoDesde);
    switch (t.estado) {
      case 'travou':
        return { texto: `Sem texto novo há ${ha}.`, classe: 'alerta' };
      case 'aguardando':
        return { texto: `A IA terminou e a vez é sua, desde ${hora(t.estadoDesde)}.`, classe: 'espera' };
      case 'rodando':
        return { texto: `Gerando há ${ha}.`, classe: '' };
      case 'na-fila':
        return {
          // Na fila sem posição = a janela já está abrindo o chat dela.
          texto:
            t.posicaoNaFila === null ? 'Abrindo o chat da tarefa…' : `Esperando vaga: ${t.posicaoNaFila}º da fila.`,
          classe: '',
        };
      case 'pronta':
        return { texto: `Você marcou como pronta ${dataEHora(t.estadoDesde, agora)}.`, classe: '' };
    }
  }

  /** O que o boletim diz da tarefa, pro rodapé do cartão. */
  function rodapeDoCartao(t: TarefaUi, agora: number): HTMLElement {
    const r = el('span', '', 'rodape');
    const ultimoBoletim = t.boletins.at(-1);
    if (t.desatualizado !== null) {
      const tag = el('span', '', 'tag espera');
      const marca = el('span', '!');
      marca.setAttribute('aria-hidden', 'true');
      tag.append(
        marca,
        document.createTextNode(
          `boletim desatualizado: feito na troca ${t.desatualizado.feitoNaTroca} de ${t.desatualizado.trocas}`,
        ),
      );
      r.append(tag);
    } else if (ultimoBoletim !== undefined) {
      r.append(el('span', `boletim atual (troca ${ultimoBoletim.feitoNaTroca})`));
    } else r.append(el('span', t.estado === 'na-fila' ? 'o pedido já está escrito' : 'sem boletim ainda'));
    if (t.vistaEm !== null && t.estado !== 'na-fila')
      r.append(el('span', agora - t.vistaEm < 10_000 ? 'visto agora' : `visto há ${duracao(agora - t.vistaEm)}`));
    return r;
  }

  function cartao(t: TarefaUi, estado: TarefasUi, nomes: Map<string, string>): HTMLButtonElement {
    const m = ESTADOS[t.estado];
    const c = el('button', '', `tarefa ${m.classe}`);
    c.type = 'button';
    c.addEventListener('click', () => ir({ tipo: 'tarefa', id: t.id }));
    const linha1 = el('span', '', 'linha1');
    linha1.append(el('span', t.titulo, 'titulo'), estadoEl(t.estado));
    const linha2 = el('span', '', 'linha2');
    const chat = el('span', '', 'chat-fechado');
    const caixa = el('span', t.chatAberto ? '▣' : '▢');
    caixa.setAttribute('aria-hidden', 'true');
    chat.append(caixa, document.createTextNode(t.chatAberto ? ' chat aberto' : ' chat fechado'));
    linha2.append(
      iaEl(t.ia, nomes.get(t.ia) ?? t.ia),
      el('span', `${t.modelo} · ${t.forca}`),
      el('span', t.trocas === 0 ? 'sem trocas' : `troca ${t.trocas}`),
      chat,
    );
    const d = detalheDoCartao(t, estado.agora);
    c.append(linha1, linha2, el('span', d.texto, `detalhe ${d.classe}`.trim()), rodapeDoCartao(t, estado.agora));
    return c;
  }

  /** A faixa do coordenador no topo da lista: quem está com o crachá. Clicar abre a tela dele. */
  function faixaDoCoordenador(estado: TarefasUi): HTMLElement[] {
    const c = estado.coordenador;
    if (c === undefined) return [];
    const f = el('button', '', 'faixa');
    f.type = 'button';
    f.addEventListener('click', () => ir({ tipo: 'coordenador' }));
    f.append(el('span', 'Coordenador', 'selo-cracha'));
    if (c.chat === null) f.append(el('span', 'ninguém com o crachá', 'nota'));
    else f.append(iaEl(c.chat.ia, c.chat.rotulo));
    if (c.troca !== null) f.append(el('span', 'passando o crachá', 'tag espera'));
    else if (c.chat !== null && c.temNovidade) f.append(el('span', 'tem novidade', 'tag'));
    f.append(el('span', '', 'espaco'), el('span', 'ver →', 'nota'));
    f.title = 'O coordenador sabe como está cada tarefa, mas só age quando você pede';
    return [f];
  }

  function telaVazia(estado: TarefasUi): HTMLElement[] {
    const central = el('div', '', 'central');
    const icone = el('div', '▢︎', 'grande-icone');
    icone.setAttribute('aria-hidden', 'true');
    const passos = el('ol', '', 'como');
    for (const p of [
      'Você escolhe a IA, o modelo e a força, e escreve o pedido.',
      'A janela abre uma conversa nova e acompanha de fora se está rodando, esperando você ou travada.',
      'Quando você marca como pronta, ela pede um boletim à IA, com a sua aprovação.',
    ])
      passos.append(el('li', p));
    central.append(
      icone,
      el('h2', 'Nenhuma tarefa ainda'),
      el(
        'p',
        'Uma tarefa é um chat novo numa IA que você escolhe, com um pedido e um boletim do que ela entendeu e entregou.',
      ),
      botao('Criar a primeira tarefa', 'primario', () => ir({ tipo: 'nova' })),
      passos,
    );
    return [...avisoDeFalha(), ...faixaDoCoordenador(estado), central];
  }

  function telaDeErro(erro: string): HTMLElement[] {
    const central = el('div', '', 'central erro');
    central.style.paddingTop = '20px';
    const icone = el('div', '⚠︎', 'grande-icone');
    icone.setAttribute('aria-hidden', 'true');
    const acoes = el('div', '', 'botoes');
    acoes.append(
      botao('Tentar de novo', 'primario', () => void api.pedirEstado().then(desenhar)),
      botao(detalheDoErro ? 'Esconder o detalhe' : 'Ver o detalhe', '', () => {
        detalheDoErro = !detalheDoErro;
        redesenhar();
      }),
    );
    central.append(
      icone,
      el('h2', 'Não consegui carregar as tarefas'),
      el('p', 'Suas tarefas estão guardadas; o que falhou foi ler a lista. Nada foi apagado.'),
      acoes,
    );
    if (detalheDoErro) central.append(el('pre', erro, 'detalhe-do-erro'));
    return [central];
  }

  function naoLigada(): HTMLElement[] {
    const central = el('div', '', 'central');
    const icone = el('div', '◷︎', 'grande-icone');
    icone.setAttribute('aria-hidden', 'true');
    central.append(
      icone,
      el('h2', 'Carregando as tarefas'),
      el('p', 'A janela ainda não mandou a lista. Nada foi perdido.'),
    );
    return [central];
  }

  function telaDaLista(estado: TarefasUi): HTMLElement[] {
    if (estado.tarefas.length === 0) return telaVazia(estado);
    const nomes = new Map(estado.opcoes.map((o) => [o.ia, o.nome]));
    const rodando = estado.tarefas.filter((t) => t.estado === 'rodando').length;
    const naFila = estado.tarefas.filter((t) => t.estado === 'na-fila').length;

    const resumo = el('div', '', 'resumo');
    resumo.append(
      el('span', estado.limite === null ? `${rodando} rodando` : `${rodando} de ${estado.limite} rodando`, 'grande'),
    );
    if (naFila > 0) resumo.append(el('span', `${naFila} na fila`, 'tag'));

    const filtros = el('div', '', 'filtros');
    filtros.setAttribute('role', 'group');
    filtros.setAttribute('aria-label', 'Filtro');
    for (const f of FILTROS) {
      const n = estado.tarefas.filter(f.vale).length;
      const b = botao(`${f.texto} ${n}`, filtro === f.id ? 'ativo' : '', () => {
        filtro = f.id;
        redesenhar();
      });
      b.setAttribute('aria-pressed', String(filtro === f.id));
      filtros.append(b);
    }

    const atual = FILTROS.find((f) => f.id === filtro) ?? FILTROS[0];
    const visiveis = ordenar(estado.tarefas.filter((t) => atual?.vale(t) ?? true));
    const cartoes =
      visiveis.length === 0
        ? [el('p', 'Nenhuma tarefa neste filtro.', 'vazio')]
        : visiveis.map((t) => cartao(t, estado, nomes));

    const rodape = el('div', '', 'rodape-fixo');
    const bs = el('div', '', 'botoes');
    bs.append(botao('+ Nova tarefa', 'primario', () => ir({ tipo: 'nova' })));
    rodape.append(bs);
    return [...avisoDeFalha(), resumo, ...faixaDoCoordenador(estado), filtros, ...cartoes, rodape];
  }

  // ---------- criar tarefa ----------

  function telaNova(estado: TarefasUi): HTMLElement[] {
    const voltar = botao('← Tarefas', 'voltar', () => ir({ tipo: 'lista' }));
    if (estado.opcoes.length === 0)
      return [voltar, el('p', 'A janela ainda não disse quais IAs dá pra usar nas tarefas.', 'vazio')];
    const opcoes = estado.opcoes.find((o) => o.ia === rascunho.ia) ?? estado.opcoes[0];
    if (opcoes === undefined) return [voltar];
    if (rascunho.ia !== opcoes.ia) {
      rascunho.ia = opcoes.ia;
      rascunho.modelo = opcoes.modelos[0] ?? '';
      rascunho.forca = opcoes.forcas[0] ?? '';
    }

    const form = el('form');
    form.addEventListener('submit', (e) => e.preventDefault());

    // IA
    const campoIa = el('div', '', 'campo');
    campoIa.append(el('span', 'IA', 'rotulo'));
    const segIa = el('div', '', 'segmentos');
    segIa.setAttribute('role', 'group');
    segIa.setAttribute('aria-label', 'IA');
    for (const o of estado.opcoes)
      segIa.append(
        botao(o.nome, o.ia === rascunho.ia ? 'ativo' : '', () => {
          if (o.ia === rascunho.ia) return;
          rascunho.ia = o.ia;
          rascunho.modelo = o.modelos[0] ?? '';
          rascunho.forca = o.forcas[0] ?? '';
          redesenhar();
        }),
      );
    campoIa.append(segIa);

    // Modelo: o que o site oferece, ou texto livre enquanto a lista não foi medida.
    const campoModelo = el('div', '', 'campo');
    const rotuloModelo = el('label', 'Modelo');
    rotuloModelo.htmlFor = 'tarefa-modelo';
    campoModelo.append(rotuloModelo);
    if (opcoes.modelos.length > 0) {
      const sel = document.createElement('select');
      sel.id = 'tarefa-modelo';
      for (const nome of opcoes.modelos) {
        const o = document.createElement('option');
        o.value = nome;
        o.textContent = nome;
        sel.append(o);
      }
      sel.value = opcoes.modelos.includes(rascunho.modelo) ? rascunho.modelo : (opcoes.modelos[0] ?? '');
      rascunho.modelo = sel.value;
      sel.addEventListener('change', () => {
        rascunho.modelo = sel.value;
      });
      campoModelo.append(sel);
    } else {
      const entrada = document.createElement('input');
      entrada.type = 'text';
      entrada.id = 'tarefa-modelo';
      entrada.value = rascunho.modelo;
      entrada.maxLength = 100;
      entrada.placeholder = 'como o site mostra, ex.: Sonnet 5.5';
      entrada.addEventListener('input', () => {
        rascunho.modelo = entrada.value;
        atualizarBotao();
      });
      campoModelo.append(
        entrada,
        el('p', 'A lista de modelos deste site ainda não foi lida: digite o nome como ele aparece.', 'ajuda'),
      );
    }

    // Força
    const campoForca = el('div', '', 'campo');
    campoForca.append(el('span', 'Força', 'rotulo'));
    if (opcoes.forcas.length > 0) {
      const seg = el('div', '', 'segmentos');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Força');
      for (const f of opcoes.forcas)
        seg.append(
          botao(f, f === rascunho.forca ? 'ativo' : '', () => {
            rascunho.forca = f;
            redesenhar();
          }),
        );
      campoForca.append(seg, el('p', 'As opções mudam por IA. Mais força gasta mais do seu plano.', 'ajuda'));
    } else {
      const entrada = document.createElement('input');
      entrada.type = 'text';
      entrada.setAttribute('aria-label', 'Força');
      entrada.value = rascunho.forca;
      entrada.maxLength = 100;
      entrada.placeholder = 'ex.: alta';
      entrada.addEventListener('input', () => {
        rascunho.forca = entrada.value;
        atualizarBotao();
      });
      campoForca.append(
        entrada,
        el('p', 'As opções de força deste site ainda não foram lidas: digite como ele mostra.', 'ajuda'),
      );
    }

    // Pedido
    const campoPedido = el('div', '', 'campo');
    const rotuloPedido = el('label', 'Pedido');
    rotuloPedido.htmlFor = 'tarefa-pedido';
    const pedido = document.createElement('textarea');
    pedido.id = 'tarefa-pedido';
    pedido.placeholder = 'O que essa tarefa precisa entregar?';
    pedido.value = rascunho.pedido;
    pedido.addEventListener('input', () => {
      rascunho.pedido = pedido.value;
      atualizarBotao();
    });
    campoPedido.append(rotuloPedido, pedido);

    // O que vai acontecer: abre agora ou entra na fila.
    const rodando = estado.tarefas.filter((t) => t.estado === 'rodando').length;
    const cheio = estado.limite !== null && rodando >= estado.limite;
    const nota = cheio
      ? aviso(
          'neutro',
          '◷︎',
          'Vai entrar na fila.',
          ` Já tem ${plural(rodando, 'tarefa rodando', 'tarefas rodando')} (limite: ${estado.limite}). Quando uma parar de gerar, esta abre sozinha. Cada chat aberto pesa uns 300 MB.`,
        )
      : aviso('neutro', '▣︎', 'Abre uma conversa nova.', ' Cada chat aberto pesa uns 300 MB.');

    const criar = botao('Criar tarefa', 'primario', () => {
      if (!podeCriar()) return;
      void enviar({
        tipo: 'criar',
        ia: rascunho.ia,
        modelo: rascunho.modelo.trim(),
        forca: rascunho.forca.trim(),
        pedido: rascunho.pedido,
      }).then((ok) => {
        if (!ok) return;
        rascunho.pedido = '';
        ir({ tipo: 'lista' });
      });
    });
    const podeCriar = (): boolean =>
      rascunho.pedido.trim() !== '' && rascunho.modelo.trim() !== '' && rascunho.forca.trim() !== '';
    const atualizarBotao = (): void => {
      criar.disabled = !podeCriar();
    };
    atualizarBotao();

    const rodape = el('div', '', 'rodape-fixo');
    const bs = el('div', '', 'botoes');
    bs.append(
      criar,
      botao('Cancelar', '', () => ir({ tipo: 'lista' })),
    );
    rodape.append(el('p', 'O pedido sai como você digitou. O que a janela acrescentar passa pela Aprovação.'), bs);

    form.append(campoIa, campoModelo, campoForca, campoPedido, nota, rodape);
    const titulo = el('h3', 'Nova tarefa');
    titulo.style.marginTop = '2px';
    return [...avisoDeFalha(), voltar, titulo, form];
  }

  // ---------- boletim da tarefa ----------

  const NOMES_DOS_CAMPOS: Record<CampoUi, { titulo: string; curto: string }> = {
    pedido: { titulo: 'Pedido (como a IA entendeu)', curto: 'Pedido' },
    entregue: { titulo: 'Entregue até agora', curto: 'Entregue' },
    falta: { titulo: 'Falta, ou concluído', curto: 'Falta' },
  };
  const CAMPOS: readonly CampoUi[] = ['pedido', 'entregue', 'falta'];

  function pedirBoletim(t: TarefaUi, texto: string, classe = 'pequeno primario'): HTMLButtonElement {
    const b = botao(
      texto,
      classe,
      () => void enviar({ tipo: 'pedir-boletim', id: t.id }),
      'A janela escreve o pedido de boletim e ele espera na Aprovação: não sai sozinho',
    );
    b.disabled = !t.podePedirBoletim;
    if (b.disabled)
      b.title = t.boletimPedido
        ? 'Já tem um pedido de boletim desta tarefa na Aprovação ou esperando a IA.'
        : t.estado === 'na-fila'
          ? 'A tarefa ainda está na fila.'
          : !t.chatAberto
            ? 'Abra o chat da tarefa primeiro.'
            : 'Só dá pra pedir com a IA parada, esperando você.';
    return b;
  }

  function avisosDaTarefa(t: TarefaUi, nome: string): HTMLElement[] {
    const out: HTMLElement[] = [];
    const abrir = (texto: string): HTMLButtonElement =>
      botao(texto, 'pequeno', () => void enviar({ tipo: 'abrir-chat', id: t.id }));
    for (const a of t.avisos) {
      if (a.tipo === 'adaptador')
        out.push(
          aviso(
            'erro',
            '⚠︎',
            `O ${nome} mudou de layout.`,
            ` A janela não achou ${a.detalhe ?? 'um elemento da página'}. O estado dessa tarefa fica como o último visto (${ESTADOS[t.estado].texto.toLowerCase()}${t.vistaEm === null ? '' : `, ${hora(t.vistaEm)}`}).`,
            [abrir('Abrir o chat')],
          ),
        );
      else if (a.tipo === 'login')
        out.push(
          aviso(
            'erro',
            '⚠︎',
            `O login do ${nome} caiu.`,
            ' A tarefa continua aqui, mas o chat precisa que você entre de novo.',
            [abrir('Entrar de novo')],
          ),
        );
      else {
        const ultimoBoletim = t.boletins.at(-1);
        out.push(
          aviso(
            'padrao',
            '!︎',
            'O boletim não veio.',
            ` A IA respondeu, mas sem o bloco com a marca.${
              ultimoBoletim === undefined
                ? ''
                : ` Continua valendo o boletim da troca ${ultimoBoletim.feitoNaTroca}${t.desatualizado === null ? '' : ' (desatualizado)'}.`
            }`,
            [pedirBoletim(t, 'Pedir de novo'), el('span', 'gasta uma mensagem do plano', 'nota')],
          ),
        );
      }
    }
    return out;
  }

  function campoDaIa(campo: CampoUi, b: BoletimUi, limite: number, discorda: boolean): HTMLElement {
    const valor = b.ia[campo];
    const cortou = b.cortados.includes(campo);
    const c = el('div', '', 'campo-ia');
    const nome = el('div', '', 'nome');
    nome.append(
      el('span', NOMES_DOS_CAMPOS[campo].titulo),
      el('span', '', 'espaco'),
      el('span', `${valor.length}/${limite}${cortou ? ' · cortado' : ''}`, cortou ? 'tam cortou' : 'tam'),
    );
    const texto = el('p', valor, 'texto');
    // Se quem cortou já deixou o aviso no fim do texto, não repete.
    if (cortou && !/\[cortado pela janela\]\s*$/.test(valor)) {
      texto.append(el('span', ` [cortado: passava de ${limite} caracteres]`, 'corte'));
    }
    if (campo === 'falta' && discorda) texto.title = 'A IA diz concluído, mas a janela vê o chat gerando.';
    c.append(nome, texto);
    return c;
  }

  function telaDaTarefa(t: TarefaUi, estado: TarefasUi): HTMLElement[] {
    const nomes = new Map(estado.opcoes.map((o) => [o.ia, o.nome]));
    const nome = nomes.get(t.ia) ?? t.ia;
    const ultimoBoletim = t.boletins.at(-1);

    const cabeca = el('div', '', 'cabeca-tarefa');
    const linha = el('div', '', 'linha');
    linha.append(estadoEl(t.estado, true), iaEl(t.ia, nome), el('span', `${t.modelo} · ${t.forca}`));
    cabeca.append(el('h2', t.titulo), linha);

    const avisos: HTMLElement[] = [];
    if (t.desatualizado !== null)
      avisos.push(
        aviso(
          'padrao',
          '!︎',
          'Boletim desatualizado.',
          ` Feito na troca ${t.desatualizado.feitoNaTroca} de ${t.desatualizado.trocas}.`,
          [pedirBoletim(t, 'Pedir boletim novo'), el('span', 'vai pra Aprovação antes de enviar', 'nota')],
        ),
      );
    if (t.boletimPedido)
      avisos.push(
        aviso(
          'neutro',
          '◷︎',
          'Boletim pedido.',
          ' O pedido está na Aprovação ou esperando a IA responder. Quando a resposta chegar, a janela guarda o boletim aqui.',
        ),
      );
    if (t.fechaQuandoParar)
      avisos.push(
        aviso(
          'neutro',
          '▢︎',
          'O chat fecha quando a IA parar.',
          ' Ela ainda está gerando: a janela não corta a resposta.',
        ),
      );
    avisos.push(...avisosDaTarefa(t, nome));
    if (ultimoBoletim !== undefined && ultimoBoletim.cortados.length > 0)
      avisos.push(
        aviso(
          'padrao',
          '✂︎',
          'Boletim cortado.',
          ` ${ultimoBoletim.cortados.length === 1 ? `O campo "${NOMES_DOS_CAMPOS[ultimoBoletim.cortados[0] ?? 'falta'].curto}" passava` : `Os campos ${ultimoBoletim.cortados.map((c) => `"${NOMES_DOS_CAMPOS[c].curto}"`).join(' e ')} passavam`} de ${estado.limiteDoCampo} caracteres e foi cortado. O resto continua na conversa.`.replace(
            'e foi cortado',
            ultimoBoletim.cortados.length === 1 ? 'e foi cortado' : 'e foram cortados',
          ),
        ),
      );
    for (const a of avisos) a.style.marginTop = a === avisos[0] ? '12px' : '';

    // A parte da janela: só a janela escreve.
    const janela = el('section', '', 'parte janela');
    const cabJanela = el('header');
    cabJanela.append(el('strong', 'A janela viu'), el('span', 'só a janela escreve', 'autor'));
    const dl = el('dl');
    const linhaDl = (rotulo: string, ...itens: (string | HTMLElement)[]): void => {
      const dd = el('dd');
      dd.append(...itens.map((i) => (typeof i === 'string' ? document.createTextNode(i) : i)));
      dl.append(el('dt', rotulo), dd);
    };
    linhaDl('IA e modelo', `${nome} · ${t.modelo}`);
    linhaDl('Força', t.forca);
    linhaDl(
      'Estado',
      estadoEl(t.estado),
      t.estado === 'pronta'
        ? ` desde ${dataEHora(t.estadoDesde, estado.agora)}`
        : ` há ${duracao(estado.agora - t.estadoDesde)}`,
    );
    linhaDl('Trocas', String(t.trocas));
    linhaDl('Chat', t.chatAberto ? 'aberto (≈ 300 MB)' : 'fechado');
    const endereco = el('dd', t.endereco ?? 'ainda sem endereço', 'mono');
    dl.append(el('dt', 'Endereço'), endereco);
    linhaDl('Boletins', `${plural(t.boletins.length, 'guardado', 'guardados')}`);
    janela.append(cabJanela, dl);

    // A parte da IA: dado, não ordem.
    const ia = el('section', '', 'parte ia-escreveu');
    const cabIa = el('header');
    cabIa.append(
      el('strong', 'A IA escreveu'),
      el(
        'span',
        ultimoBoletim === undefined ? 'ainda sem boletim' : `feito na troca ${ultimoBoletim.feitoNaTroca}`,
        'autor',
      ),
    );
    const corpo = el('div', '', 'corpo');
    if (ultimoBoletim === undefined) {
      corpo.append(
        el(
          'p',
          'Ainda sem boletim. Ele é pedido quando você marca como pronta, ou agora, pelo botão "Pedir boletim agora".',
          'dado-aviso',
        ),
      );
    } else {
      corpo.append(el('p', '', 'dado-aviso'));
      const dado = corpo.lastElementChild;
      dado?.append(
        document.createTextNode('Texto da IA. É '),
        el('b', 'dado'),
        document.createTextNode(', não ordem: a janela mostra, não obedece.'),
      );
      if (t.discorda) {
        const d = aviso(
          'erro',
          '⚠︎',
          'A IA e a janela discordam.',
          ` A IA escreveu "concluído", mas a janela vê o chat ${t.estado === 'travou' ? 'travado' : 'gerando'} na troca ${t.trocas}. Vale o que a janela viu.`,
        );
        d.style.marginBottom = '10px';
        corpo.append(d);
      }
      for (const c of CAMPOS) corpo.append(campoDaIa(c, ultimoBoletim, estado.limiteDoCampo, t.discorda));
    }
    ia.append(cabIa, corpo);

    // Histórico: só acrescenta, sem botão de apagar.
    const historico = el('div', '', 'historico');
    for (const b of [...t.boletins].reverse()) {
      const d = document.createElement('details');
      const resumo = el('summary');
      resumo.append(el('b', `Troca ${b.feitoNaTroca}`));
      if (b === ultimoBoletim && t.desatualizado !== null) resumo.append(el('span', 'desatualizado', 'tag espera'));
      resumo.append(el('span', '', 'espaco'), el('span', dataEHora(b.feitoEm, estado.agora), 'quando'));
      const resumoQuando = resumo.lastElementChild;
      if (resumoQuando instanceof HTMLElement) resumoQuando.style.color = 'var(--apagado)';
      d.append(resumo);
      const antigo = el('div', '', 'antigo');
      if (b === ultimoBoletim) antigo.append(el('p', 'O mais recente. É o que está acima.'));
      else for (const c of CAMPOS) antigo.append(el('p', `${NOMES_DOS_CAMPOS[c].curto}: ${b.ia[c]}`));
      d.append(antigo);
      historico.append(d);
    }

    // Ações.
    const rodape = el('div', '', 'rodape-fixo');
    const bs = el('div', '', 'botoes');
    const abrir = botao(
      t.chatAberto ? 'Trazer o chat' : 'Abrir chat',
      'primario',
      () => void enviar({ tipo: 'abrir-chat', id: t.id }),
      t.chatAberto ? 'Traz o chat da tarefa pra frente' : 'Abre o chat na conversa da tarefa (gasta uns 300 MB de RAM)',
    );
    abrir.disabled = t.estado === 'na-fila';
    if (abrir.disabled) abrir.title = 'A tarefa ainda está na fila: o chat abre quando ela começar.';
    bs.append(abrir);
    if (t.estado !== 'pronta') {
      const pronta = botao(
        'Marcar como pronta',
        '',
        () => void enviar({ tipo: 'marcar-pronta', id: t.id }),
        'Só você marca. Antes, a janela pede o boletim (você aprova)',
      );
      const pode = t.estado === 'aguardando' || t.estado === 'travou';
      pronta.disabled = !pode;
      if (!pode)
        pronta.title =
          t.estado === 'na-fila'
            ? 'A tarefa ainda está na fila.'
            : 'A IA ainda está respondendo: espere ela parar pra marcar como pronta.';
      bs.append(pronta);
    }
    bs.append(pedirBoletim(t, 'Pedir boletim agora', ''));
    if (t.chatAberto && !t.fechaQuandoParar)
      bs.append(
        botao(
          'Fechar chat',
          'pequeno',
          () => void enviar({ tipo: 'fechar-chat', id: t.id }),
          t.estado === 'rodando'
            ? 'A IA está gerando: o chat fecha sozinho quando ela parar'
            : 'Libera a RAM; a tarefa guarda o último estado visto',
        ),
      );
    const nota = el('p', '"Pronta" só você marca. Se você escrever numa tarefa pronta, ela volta pra rodando.');
    nota.style.margin = '6px 0 0';
    rodape.append(bs, nota);

    const titulo = el('h3', 'Histórico ');
    titulo.append(el('small', 'só acrescenta, nenhum é apagado'));
    return [
      ...avisoDeFalha(),
      botao('← Tarefas', 'voltar', () => ir({ tipo: 'lista' })),
      cabeca,
      ...avisos,
      janela,
      ia,
      ...(t.boletins.length > 0 ? [titulo, historico] : []),
      rodape,
    ];
  }

  // ---------- coordenador ----------

  const NOMES_DO_COORDENADOR: Record<CampoDoCoordenadorUi, string> = {
    plano: 'Plano',
    prioridades: 'Prioridades',
    perguntas: 'Perguntas sem resposta',
  };
  const CAMPOS_DO_COORDENADOR: readonly CampoDoCoordenadorUi[] = ['plano', 'prioridades', 'perguntas'];

  const FASES_DA_TROCA: Record<'boletim' | 'esperando-boletim' | 'pacote', string> = {
    boletim: 'O pedido de boletim pro coordenador que sai está na Aprovação.',
    'esperando-boletim': 'Esperando o coordenador que sai escrever o boletim dele.',
    pacote:
      'O pacote do novo coordenador está na Aprovação. Aprovando, a janela abre conversa nova nele e anexa o pacote na caixa, sem enviar.',
  };

  /** "14:20" se for hoje; "12/12 14:20" se não. */
  function horaCurta(ts: number, agora: number): string {
    const d = new Date(ts);
    const hoje = new Date(agora);
    const mesmoDia =
      d.getFullYear() === hoje.getFullYear() && d.getMonth() === hoje.getMonth() && d.getDate() === hoje.getDate();
    return mesmoDia ? hora(ts) : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hora(ts)}`;
  }

  function crachaDoCoordenador(c: CoordenadorUi): HTMLElement[] {
    const cracha = el('div', '', 'cracha');
    cracha.append(el('span', 'Coordenador', 'selo-cracha'));
    if (c.chat === null) cracha.append(el('span', 'Ninguém com o crachá', 'nota'));
    else cracha.append(iaEl(c.chat.ia, c.chat.rotulo));
    cracha.append(el('span', '', 'espaco'));
    if (c.chat !== null) {
      const atualizar = botao(
        'Atualizar',
        'pequeno',
        () => void enviar({ tipo: 'atualizar-coordenador' }),
        'Manda pro coordenador só o que mudou (boletins novos e decisões). Passa pela Aprovação e vai anexado, sem enviar',
      );
      atualizar.disabled = c.troca !== null || !c.temNovidade;
      if (atualizar.disabled)
        atualizar.title = c.troca !== null ? 'Espere a troca de crachá terminar.' : 'Nada novo desde o último pacote.';
      cracha.append(atualizar);
    }

    // Passar (ou dar) o crachá.
    const campo = el('div', '', 'campo');
    const rotulo = el('label', c.chat === null ? 'Dar o crachá pra' : 'Passar o crachá pra');
    rotulo.htmlFor = 'coordenador-candidato';
    campo.append(rotulo);
    if (c.candidatos.length === 0) {
      campo.append(
        el(
          'p',
          'Nenhum chat pode receber agora. Abra um chat pela barra de cima e deixe ele sem linhas: chat de tarefa e chat ligado por linha ficam de fora.',
          'ajuda',
        ),
      );
      return [cracha, campo];
    }
    if (!c.candidatos.some((x) => x.id === candidatoEscolhido)) candidatoEscolhido = c.candidatos[0]?.id ?? '';
    const sel = document.createElement('select');
    sel.id = 'coordenador-candidato';
    for (const x of c.candidatos) {
      const o = document.createElement('option');
      o.value = x.id;
      o.textContent = x.rotulo;
      sel.append(o);
    }
    sel.value = candidatoEscolhido;
    sel.addEventListener('change', () => {
      candidatoEscolhido = sel.value;
    });
    const passar = botao('Passar crachá', 'primario', () => {
      if (candidatoEscolhido !== '') void enviar({ tipo: 'passar-cracha', chat: candidatoEscolhido });
    });
    passar.disabled = c.troca !== null;
    if (passar.disabled) passar.title = 'Já tem uma troca de crachá em andamento.';
    const linha = el('div', '', 'botoes');
    linha.style.margin = '0';
    linha.append(sel, passar);
    campo.append(
      linha,
      el(
        'p',
        c.chat === null
          ? 'A janela abre conversa nova nele e anexa o pacote (objetivo, boletins e registro) na caixa, sem enviar. Passa pela Aprovação.'
          : `Antes, a janela pede o boletim de ${c.chat.rotulo} (plano, prioridades e perguntas). Depois abre conversa nova no escolhido e anexa o pacote, sem enviar. Tudo passa pela Aprovação.`,
        'ajuda',
      ),
    );
    return [cracha, campo];
  }

  function oQueRecebe(): HTMLElement {
    const ul = el('ul', '', 'recebe');
    const item = (sim: boolean, texto: string): void => {
      const li = el('li', '', sim ? '' : 'nunca');
      const marca = el('span', sim ? '✓' : '✕');
      marca.setAttribute('aria-hidden', 'true');
      li.append(marca, el('span', texto, 'quem'), el('span', sim ? '' : 'nunca', 'tam'));
      ul.append(li);
    };
    item(true, 'Seu objetivo');
    item(true, 'Boletins das tarefas (as duas partes separadas)');
    item(true, 'Registro de decisões');
    item(true, 'Boletim do coordenador anterior');
    item(false, 'A conversa do coordenador antigo e as conversas das tarefas');
    return ul;
  }

  function objetivoDoCoordenador(c: CoordenadorUi): HTMLElement {
    const parte = el('section', '', 'parte janela');
    const cab = el('header');
    cab.append(el('strong', 'Seu objetivo'), el('span', 'você escreve', 'autor'));
    const corpo = el('div', '', 'corpo');
    const caixa = document.createElement('textarea');
    caixa.setAttribute('aria-label', 'Objetivo');
    caixa.maxLength = c.limiteDoObjetivo;
    caixa.placeholder = 'O que todas as tarefas juntas precisam entregar?';
    caixa.value = rascunhoDoObjetivo ?? c.objetivo;
    const tam = el('span', '', 'nota');
    const guardar = botao('Guardar objetivo', 'pequeno', () => {
      const texto = rascunhoDoObjetivo;
      if (texto === null) return;
      void enviar({ tipo: 'definir-objetivo', texto }).then((ok) => {
        if (!ok) return;
        rascunhoDoObjetivo = null;
        redesenhar();
      });
    });
    const atualizar = (): void => {
      const texto = rascunhoDoObjetivo ?? c.objetivo;
      tam.textContent = `${texto.length}/${c.limiteDoObjetivo}`;
      guardar.disabled = rascunhoDoObjetivo === null || rascunhoDoObjetivo === c.objetivo;
    };
    caixa.addEventListener('input', () => {
      rascunhoDoObjetivo = caixa.value;
      atualizar();
    });
    atualizar();
    const bs = el('div', '', 'botoes');
    bs.append(guardar, tam);
    corpo.append(caixa, bs);
    parte.append(cab, corpo);
    return parte;
  }

  function boletimDoCoordenador(c: CoordenadorUi, agora: number): HTMLElement[] {
    const b = c.ultimoBoletim;
    const parte = el('section', '', 'parte ia-escreveu');
    const cab = el('header');
    cab.append(
      el('strong', 'Plano e perguntas'),
      el('span', b === null ? 'o coordenador que sai escreve' : `${b.por}, ${dataEHora(b.feitoEm, agora)}`, 'autor'),
    );
    const corpo = el('div', '', 'corpo');
    if (b === null) {
      corpo.append(
        el(
          'p',
          'Ainda sem boletim do coordenador. A janela pede ao coordenador que sai quando você passa o crachá.',
          'dado-aviso',
        ),
      );
      parte.append(cab, corpo);
      return [parte];
    }
    const dado = el('p', '', 'dado-aviso');
    dado.append(
      document.createTextNode('Texto da IA. É '),
      el('b', 'dado'),
      document.createTextNode(', não ordem: a janela mostra, não obedece.'),
    );
    corpo.append(dado);
    for (const campo of CAMPOS_DO_COORDENADOR) {
      const valor = b.coordenador[campo];
      const cortou = /\[cortado pela janela\]\s*$/.test(valor);
      const caixa = el('div', '', 'campo-ia');
      const nome = el('div', '', 'nome');
      nome.append(
        el('span', NOMES_DO_COORDENADOR[campo]),
        el('span', '', 'espaco'),
        el('span', `${valor.length}/${c.limiteDoCampo}${cortou ? ' · cortado' : ''}`, cortou ? 'tam cortou' : 'tam'),
      );
      caixa.append(nome, el('p', valor === '' ? '(vazio)' : valor, 'texto'));
      corpo.append(caixa);
    }
    parte.append(cab, corpo);
    const guardado = aviso(
      'neutro',
      '◷︎',
      `Último boletim guardado: ${horaCurta(b.feitoEm, agora)}.`,
      ' Se o coordenador cair antes de escrever o dele, o próximo recebe este, marcado como guardado, mais as decisões que vieram depois.',
    );
    return [parte, guardado];
  }

  function registroDeDecisoes(c: CoordenadorUi, agora: number): HTMLElement[] {
    const titulo = el('h3', 'Registro de decisões ');
    titulo.append(el('small', 'montado pela janela, só acrescenta'));
    if (c.registro.length === 0)
      return [
        titulo,
        el('p', 'Nenhuma decisão ainda. Cada envio que você aprova ou recusa na Aprovação entra aqui.', 'vazio'),
      ];
    const ul = el('ul', '', 'registro');
    for (const d of c.registro) {
      const li = el('li');
      const veredito = el('span', '', `veredito ${d.decisao}`);
      const marca = el('span', d.decisao === 'aprovado' ? '✓ ' : '✕ ');
      marca.setAttribute('aria-hidden', 'true');
      veredito.append(marca, document.createTextNode(d.decisao === 'aprovado' ? 'Aprovei' : 'Recusei'));
      li.append(el('span', horaCurta(d.em, agora), 'hora'), el('span', d.oQue, 'texto'), veredito);
      ul.append(li);
    }
    const out: HTMLElement[] = [titulo, ul];
    if (c.decisoes > c.registro.length)
      out.push(el('p', `Mostrando as ${c.registro.length} mais novas de ${c.decisoes}.`, 'nota'));
    return out;
  }

  function telaDoCoordenador(c: CoordenadorUi, estado: TarefasUi): HTMLElement[] {
    const titulo = el('h3', 'Coordenador');
    titulo.style.marginTop = '2px';
    const dica = el(
      'p',
      'O coordenador sabe como está cada tarefa, mas só age quando você pede. Tudo que ele quiser mandar, inclusive pedir tarefa nova num bloco [[TAREFA]], espera na Aprovação.',
      'dica',
    );
    const troca =
      c.troca === null
        ? []
        : [
            aviso(
              'padrao',
              '◷︎',
              `Passando o crachá${c.troca.de === null ? '' : ` de ${c.troca.de}`} pra ${c.troca.para}.`,
              ` ${FASES_DA_TROCA[c.troca.fase]}`,
            ),
          ];
    const recebe = el('h3', 'O que o coordenador recebe');
    const boletim = el('h3', 'Boletim do coordenador');
    return [
      ...avisoDeFalha(),
      botao('← Tarefas', 'voltar', () => ir({ tipo: 'lista' })),
      titulo,
      ...crachaDoCoordenador(c),
      dica,
      ...troca,
      recebe,
      oQueRecebe(),
      boletim,
      objetivoDoCoordenador(c),
      ...boletimDoCoordenador(c, estado.agora),
      ...registroDeDecisoes(c, estado.agora),
    ];
  }

  // ---------- desenhar ----------

  function desenhar(estado: EstadoUi): void {
    if (!raiz) return;
    ultimo = estado;
    const t = estado.tarefas;
    const n = document.getElementById('n-tarefas');
    if (n) {
      n.textContent = t !== undefined && t.tarefas.length > 0 ? String(t.tarefas.length) : '';
      n.title = t === undefined ? '' : plural(t.tarefas.length, 'tarefa', 'tarefas');
    }
    if (estado.aba !== 'tarefas') return;
    // Digitando: redesenhar agora apagaria o cursor (o texto fica guardado, mas o foco se perde).
    const foco = document.activeElement;
    if (
      (vista.tipo === 'nova' || vista.tipo === 'coordenador') &&
      raiz.contains(foco) &&
      (foco instanceof HTMLTextAreaElement || foco instanceof HTMLInputElement || foco instanceof HTMLSelectElement)
    )
      return;

    const rolagem = quemRola().scrollTop;
    if (t === undefined) raiz.replaceChildren(...naoLigada());
    else if (t.erro !== null) raiz.replaceChildren(...telaDeErro(t.erro));
    else {
      const idDaVista = vista.tipo === 'tarefa' ? vista.id : null;
      const tarefa = idDaVista === null ? undefined : t.tarefas.find((x) => x.id === idDaVista);
      // A tarefa sumiu (ou nunca existiu): volta pra lista.
      if (idDaVista !== null && tarefa === undefined) vista = { tipo: 'lista' };
      const v = vista;
      if (v.tipo === 'coordenador' && t.coordenador === undefined) vista = { tipo: 'lista' };
      if (v.tipo === 'nova') raiz.replaceChildren(...telaNova(t));
      else if (v.tipo === 'tarefa' && tarefa !== undefined) raiz.replaceChildren(...telaDaTarefa(tarefa, t));
      else if (v.tipo === 'coordenador' && t.coordenador !== undefined)
        raiz.replaceChildren(...telaDoCoordenador(t.coordenador, t));
      else raiz.replaceChildren(...telaDaLista(t));
    }
    quemRola().scrollTop = rolagem;
  }

  api.aoMudar(desenhar);
  void api.pedirEstado().then(desenhar);
})();
