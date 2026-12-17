// A v2 ligada ao núcleo: tarefas, fila de tarefas, vigia, boletim pela Aprovação. O núcleo de tarefas
// (tarefas.ts) decide os estados; aqui se decide o que a janela faz com eles: quem começa, quando o pedido de
// boletim vai pra Aprovação, quando o boletim é lido e quando um chat pode fechar. Quem abre e fecha as
// views (electron) é o main.ts; daqui ele recebe só ids e textos.
//
// Tudo que a janela escreve por conta própria num chat passa pela Aprovação (FilaDeAprovacao, no Nucleo). A
// coordenação só põe na fila e, quando o Vitin aprova, faz o que o envio diz.
import {
  extrairBoletim,
  podePedirBoletim,
  tarefaProCoordenador,
  pedirBoletim as textoDoPedidoDeBoletim,
} from './boletim';
import type { CampoDaIa } from './boletim';
import {
  extrairBoletimDoCoordenador,
  lerPedidoDeTarefa,
  pacoteDoCoordenador,
  pedirBoletimDoCoordenador,
  tarefaNovaEmTexto,
} from './coordenador';
import { FilaDeTarefas, podeDescarregar } from './fila-de-tarefas';
import { acharTarefas } from './marcas';
import { horaLocal, type RegistroDeDecisoes, registroEmTexto } from './registro';
import { type OpcoesTarefas, Tarefas } from './tarefas';
import type {
  Adaptador,
  BoletimDoCoordenador,
  ChatId,
  EnvioPendente,
  NovaTarefa,
  Relogio,
  Resultado,
  Tarefa,
  TarefaId,
} from './tipos';
import { type MudancaDeEstado, type Olhada, type OpcoesVigia, VigiaDeTarefas, vigiarAteTerminar } from './vigia';

/** O que a coordenação precisa do Nucleo. Assim ela não mexe na fila de aprovação nem nos chats por conta própria. */
export interface PortaDaCoordenacao {
  readonly relogio: Relogio;
  /** O adaptador do chat da mesa, ou undefined se ele está fechado. */
  adaptador(chat: ChatId): Adaptador | undefined;
  /** O nome do chat na mesa ("Claude 2"). */
  nome(chat: ChatId): string;
  /** Põe um envio na Aprovação. */
  enfileirar(dados: Omit<EnvioPendente, 'id' | 'tokensEstimados'>): EnvioPendente;
  /** Tira um envio da Aprovação, se ainda estiver lá. */
  tirarDaFila(id: string): void;
  /** Uma marca que ninguém usou (nem o delegar). */
  marcaNova(): string;
  /** Avisa a tela que algo mudou. */
  avisar(): void;
  /** O registro de decisões (quem escreve é o Nucleo, a cada aprovar e recusar). */
  readonly registro: RegistroDeDecisoes;
  /** O chat tem alguma linha (o coordenador fica fora das linhas). */
  temLinha(chat: ChatId): boolean;
  /** O que vai no nome do arquivo anexado (coordenador-<isto>.txt); muda a cada um. */
  sufixoDeArquivo(): string;
  /** Como esperar a resposta do coordenador que sai (o mesmo vigia do delegar). */
  readonly opcoesVigia?: Partial<OpcoesVigia>;
}

export interface OpcoesCoordenacao {
  readonly tarefas?: Partial<OpcoesTarefas>;
  readonly limiteDaFila?: number;
  readonly gerarIdDeTarefa?: () => string;
  /** A hora no texto do coordenador ("17/12 14:20"); o teste troca por uma fixa. */
  readonly hora?: (em: number) => string;
}

/** O objetivo é do Vitin: texto curto, que vai inteiro pra todo coordenador. */
export const LIMITE_DO_OBJETIVO = 2000;

/** De quem é cada envio da v2 que está na Aprovação. */
type DonoDoEnvio =
  | { readonly tipo: 'boletim'; readonly tarefa: TarefaId }
  | { readonly tipo: 'boletim-do-coordenador' }
  | { readonly tipo: 'pacote-do-coordenador'; readonly pacote: PacotePendente }
  | { readonly tipo: 'tarefa-nova'; readonly nova: NovaTarefa; readonly de: ChatId };

/** O que o coordenador já recebeu: a próxima atualização leva só o que mudou depois disso. */
interface Entregue {
  readonly registroAte: number;
  readonly objetivo: string;
  /** Uma impressão de cada tarefa (estado, trocas, número do boletim). */
  readonly tarefas: ReadonlyMap<TarefaId, string>;
}

interface PacotePendente {
  readonly como: 'passar' | 'atualizar';
  readonly para: ChatId;
  readonly codigoDeTarefa: string;
  readonly entregue: Entregue;
}

/** A troca de crachá de coordenador em andamento. */
interface Troca {
  readonly de: ChatId | null;
  readonly para: ChatId;
  /** boletim: o pedido do boletim do coordenador que sai está na Aprovação ou esperando a resposta. pacote: o arquivo do novo está na Aprovação. */
  fase: 'boletim' | 'pacote';
  /** O envio na Aprovação desta fase; null enquanto espera a resposta do coordenador que sai. */
  envio: string | null;
  /** O número do boletim que o coordenador que sai escreveu nesta troca; null se ele não escreveu (caiu). */
  boletimNovo: number | null;
}

/** O coordenador de agora, como a tela vê. */
export interface SituacaoDoCoordenador {
  readonly chat: ChatId | null;
  readonly objetivo: string;
  readonly boletins: readonly BoletimDoCoordenador[];
  readonly troca: {
    readonly de: ChatId | null;
    readonly para: ChatId;
    readonly fase: 'boletim' | 'esperando-boletim' | 'pacote';
  } | null;
  /** Tem coisa nova (boletim, estado, decisão, objetivo) que o coordenador ainda não recebeu. */
  readonly temNovidade: boolean;
}

/** Um pedido de boletim em andamento numa tarefa. */
interface PedidoDeBoletim {
  readonly marca: string;
  /** O envio na Aprovação; null depois que foi mandado. */
  envio: string | null;
  /** A janela já escreveu e enviou o pedido no chat da tarefa. */
  mandado: boolean;
  /** A janela viu a IA começar a responder depois do pedido. */
  vistoRodando: boolean;
  /** O Vitin marcou pronta: a tarefa fica pronta quando o boletim chegar, ou se ele recusar o pedido. */
  marcarProntaDepois: boolean;
}

interface Extra {
  /** O chat da mesa onde a tarefa está aberta agora; null com o chat fechado. */
  chat: ChatId | null;
  boletim: PedidoDeBoletim | null;
  /** Toda marca de boletim já emitida pra esta tarefa: o chat reaberto esconde os blocos antigos também. */
  readonly marcas: string[];
  /** Os campos que a janela cortou em cada boletim, pelo número dele. */
  readonly cortados: Map<number, readonly CampoDaIa[]>;
  /** Por que o último pedido de boletim não virou boletim (a IA não mandou o bloco); null se veio. */
  boletimAusente: string | null;
}

/** O que uma passada pelas tarefas fez e o que o main precisa fazer agora. */
export interface PassadaDasTarefas {
  readonly olhada: Olhada;
  /** Chats de tarefas que podem fechar agora: o Vitin pediu enquanto a IA gerava, e ela parou. */
  readonly fechar: readonly ChatId[];
  /** Recados pro Vitin (boletim guardado, boletim que não veio). */
  readonly recados: readonly string[];
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const erro = <T>(mensagem: string): Resultado<T> => ({ ok: false, erro: mensagem });
const OK: Resultado<void> = ok(undefined);
const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const TITULO_MAXIMO = 80;

/** Primeira linha com texto do pedido, numa linha só e sem passar de 80 caracteres (a tarefa não tem título próprio). */
export function tituloDaTarefa(pedido: string): string {
  const linha = pedido.split('\n').find((l) => l.trim() !== '') ?? '';
  const limpa = linha.replace(/\s+/g, ' ').trim();
  return limpa.length <= TITULO_MAXIMO ? limpa : `${limpa.slice(0, TITULO_MAXIMO - 1).trimEnd()}…`;
}

export class Coordenacao {
  readonly tarefas: Tarefas;
  readonly fila: FilaDeTarefas;
  private readonly vigia: VigiaDeTarefas;
  private readonly extras = new Map<TarefaId, Extra>();
  /** Tarefas que o Vitin mandou fechar enquanto a IA gerava: fecham quando ela parar. */
  private readonly fecharQuandoParar = new Set<TarefaId>();
  /** De quem é cada envio da v2 que está na Aprovação. */
  private readonly envios = new Map<string, DonoDoEnvio>();

  // O coordenador (decidido pelo Vitin em 17/12: fora das linhas, crachá próprio, pede tarefa por bloco).
  private coordenadorAtual: ChatId | null = null;
  /** Algum chat já recebeu o crachá (o primeiro coordenador não tem anterior; os outros podem ter caído). */
  private jaTeveCoordenador = false;
  private objetivoAtual = '';
  private readonly historicoDoCoordenador: BoletimDoCoordenador[] = [];
  /** O código dos blocos [[TAREFA]] do coordenador de agora; muda a cada crachá. */
  private codigoDeTarefa: string | null = null;
  private entregue: Entregue | null = null;
  private troca: Troca | null = null;
  /** Blocos [[TAREFA]] já postos na Aprovação neste crachá (a mesma resposta é lida várias vezes). */
  private readonly tarefasVistas = new Set<string>();
  /** As marcas de boletim emitidas pra cada chat de coordenador (o chat esconde os blocos delas). */
  private readonly marcasDoCoordenador = new Map<ChatId, string[]>();
  private readonly vigias = new Set<Promise<void>>();
  /**
   * Decisões sobre o próprio arquivo do coordenador (aprovar ou recusar o pacote): não contam como novidade pro
   * coordenador, senão cada atualização aprovada pediria outra.
   */
  private readonly decisoesDoPacote = new Set<number>();
  private readonly hora: (em: number) => string;

  constructor(
    private readonly porta: PortaDaCoordenacao,
    opcoes: OpcoesCoordenacao = {},
  ) {
    this.hora = opcoes.hora ?? horaLocal;
    this.tarefas = new Tarefas(porta.relogio, opcoes.tarefas, opcoes.gerarIdDeTarefa);
    this.fila = new FilaDeTarefas(opcoes.limiteDaFila);
    this.vigia = new VigiaDeTarefas(
      this.tarefas,
      (id) => {
        const chat = this.chatDe(id);
        return chat === null ? undefined : porta.adaptador(chat);
      },
      porta.relogio,
    );
  }

  // ---------- criar e começar ----------

  /** A tarefa nasce na fila. Quem decide quando ela começa é a fila (`chamarDaFila`). */
  criarTarefa(nova: NovaTarefa): Resultado<Tarefa> {
    const r = this.tarefas.criar(nova);
    if (r.ok) this.porta.avisar();
    return r;
  }

  /**
   * Quem pode começar agora (vaga livre). Ficam marcadas como começando: o main abre o chat de cada uma e chama
   * `comecar`, ou `desistir` se nem conseguiu abrir.
   */
  chamarDaFila(): readonly Tarefa[] {
    const ids = this.fila.chamar(this.tarefas.todas(), this.porta.relogio.agora());
    return ids.flatMap((id) => this.tarefas.pegar(id) ?? []);
  }

  /**
   * O chat da tarefa abriu (conversa nova na IA dela) e já tem adaptador: escreve o pedido e, se `enviar`,
   * envia. Sem enviar (o main não conseguiu escolher o modelo), o pedido fica na caixa e a tarefa vai pra
   * "aguardando": a vez é do Vitin. O pedido foi digitado por ele na criação, então enviar já é o OK dele.
   */
  async comecar(id: TarefaId, chat: ChatId, opcoes: { readonly enviar: boolean }): Promise<Resultado<Tarefa>> {
    const t = this.tarefas.pegar(id);
    if (t === undefined) return erro(`A tarefa ${id} não existe.`);
    if (t.estado !== 'na-fila') return erro('A tarefa já começou.');
    const adaptador = this.porta.adaptador(chat);
    if (adaptador === undefined) {
      this.fila.falhou(id, this.porta.relogio.agora());
      return erro(`O chat da tarefa (${this.porta.nome(chat)}) não está aberto.`);
    }
    // Já é da tarefa: ninguém liga linha nele enquanto o pedido é escrito.
    this.extra(id).chat = chat;
    try {
      if (adaptador.conversaAtual() !== null) await adaptador.abrirConversaNova();
      await adaptador.escrever(t.pedidoInicial);
      if (opcoes.enviar) await adaptador.enviar();
    } catch (e) {
      this.extra(id).chat = null;
      this.fila.falhou(id, this.porta.relogio.agora());
      this.porta.avisar();
      return erro(`Não consegui começar a tarefa em ${this.porta.nome(chat)}: ${mensagemDe(e)}`);
    }
    const r = this.tarefas.iniciar(id);
    this.fila.comecou(id);
    this.porta.avisar();
    return r;
  }

  /** O main nem conseguiu abrir o chat: a tarefa volta pro lugar dela na fila e espera um pouco. */
  desistir(id: TarefaId): void {
    if (this.extras.get(id)?.chat === undefined || this.extras.get(id)?.chat === null) {
      this.fila.falhou(id, this.porta.relogio.agora());
    }
    this.porta.avisar();
  }

  // ---------- chats das tarefas ----------

  /** O chat da mesa onde a tarefa está aberta, ou null. */
  chatDe(id: TarefaId): ChatId | null {
    return this.extras.get(id)?.chat ?? null;
  }

  /** A tarefa que está aberta nesse chat da mesa, ou null se o chat não é de tarefa. */
  tarefaDoChat(chat: ChatId): TarefaId | null {
    for (const [id, e] of this.extras) if (e.chat === chat) return id;
    return null;
  }

  /**
   * O chat é de tarefa ou é o coordenador (ou vai receber o crachá): não entra em linha nem em grupo, então fica
   * fora do delegar, do comparar e da memória única.
   */
  foraDasLinhas(chat: ChatId): boolean {
    return this.tarefaDoChat(chat) !== null || chat === this.coordenadorAtual || chat === this.troca?.para;
  }

  /** Por que o chat fica fora das linhas, pra mensagem de erro. */
  papel(chat: ChatId): string {
    return this.tarefaDoChat(chat) !== null ? 'chat de tarefa' : 'o coordenador';
  }

  /** As marcas de boletim que o chat precisa esconder (a tarefa dele e os boletins de coordenador que pediu). */
  marcasParaEsconder(chat: ChatId): readonly string[] {
    const tarefa = this.tarefaDoChat(chat);
    return [...(tarefa === null ? [] : this.marcasDoBoletim(tarefa)), ...(this.marcasDoCoordenador.get(chat) ?? [])];
  }

  /** Resolve quando nenhuma espera pela resposta do coordenador está rodando. */
  async ocioso(): Promise<void> {
    while (this.vigias.size > 0) await Promise.all(this.vigias);
  }

  /** O main reabriu o chat da tarefa na conversa dela. */
  chatAbriu(id: TarefaId, chat: ChatId): Resultado<Tarefa> {
    if (this.chatDe(id) !== null && this.chatDe(id) !== chat) return erro('O chat desta tarefa já está aberto.');
    const r = this.tarefas.abrirChat(id);
    if (!r.ok) return r;
    this.extra(id).chat = chat;
    this.porta.avisar();
    return r;
  }

  /**
   * O Vitin quer fechar o chat da tarefa (libera RAM). Chat gerando nunca é descarregado: fecha quando a IA
   * parar. Também espera o boletim pedido chegar, senão a resposta se perde.
   */
  pedirFechar(id: TarefaId): Resultado<'agora' | 'quando-parar' | 'ja-fechado'> {
    const t = this.tarefas.pegar(id);
    if (t === undefined) return erro(`A tarefa ${id} não existe.`);
    if (this.chatDe(id) === null) return ok('ja-fechado');
    if (!podeDescarregar(t) || this.esperandoBoletim(id)) {
      this.fecharQuandoParar.add(id);
      this.porta.avisar();
      return ok('quando-parar');
    }
    return ok('agora');
  }

  /** O chat vai fechar quando a IA parar de gerar. */
  vaiFecharQuandoParar(id: TarefaId): boolean {
    return this.fecharQuandoParar.has(id);
  }

  /** Um chat da mesa fechou (por qualquer caminho). Se era de tarefa, a tarefa guarda o último estado visto. */
  chatFechou(chat: ChatId): void {
    this.coordenadorFechou(chat);
    const id = this.tarefaDoChat(chat);
    if (id === null) return;
    const e = this.extra(id);
    e.chat = null;
    this.tarefas.fecharChat(id);
    this.fecharQuandoParar.delete(id);
    const p = e.boletim;
    if (p !== null) {
      e.boletim = null;
      if (p.envio !== null) this.esquecerEnvio(p.envio);
      if (p.marcarProntaDepois) this.tarefas.marcarPronta(id);
    }
    this.porta.avisar();
  }

  // ---------- pronta e boletim ----------

  /**
   * O Vitin marcou a tarefa como pronta. Com a vez dele e o chat aberto, o boletim é pedido antes (pela
   * Aprovação) e a tarefa fica pronta quando ele chega, ou se o Vitin recusar o pedido. Sem dar pra pedir
   * (chat fechado, IA travada), marca pronta direto, sem boletim. Devolve o recado pro Vitin.
   */
  marcarPronta(id: TarefaId): Resultado<string> {
    const t = this.tarefas.pegar(id);
    if (t === undefined) return erro(`A tarefa ${id} não existe.`);
    if (t.estado === 'pronta') return ok('A tarefa já está pronta.');
    const e = this.extra(id);
    if (e.boletim !== null) {
      e.boletim.marcarProntaDepois = true;
      this.porta.avisar();
      return ok('Já tem um boletim pedido: a tarefa fica pronta quando ele chegar.');
    }
    if (t.estado === 'aguardando' && this.chatDe(id) !== null) {
      const r = this.pedirBoletim(id, true);
      if (!r.ok) return r;
      return ok(
        'Pedido de boletim na Aprovação. A tarefa fica pronta quando o boletim chegar (ou se você recusar o pedido).',
      );
    }
    const r = this.tarefas.marcarPronta(id);
    if (!r.ok) return r;
    this.porta.avisar();
    const porque = t.estado === 'travou' ? 'a IA parecia travada' : 'o chat estava fechado';
    return ok(`Tarefa marcada como pronta, sem boletim: ${porque}.`);
  }

  /**
   * "Pedir boletim agora": o pedido vai pra Aprovação, entre marcas que a janela emite. Devolve a marca, pro
   * main mandar o chat esconder o bloco quando ele chegar.
   */
  pedirBoletim(id: TarefaId, marcarProntaDepois = false): Resultado<string> {
    const t = this.tarefas.pegar(id);
    if (t === undefined) return erro(`A tarefa ${id} não existe.`);
    const e = this.extra(id);
    if (e.boletim !== null) return erro('Já tem um pedido de boletim desta tarefa esperando.');
    const pode = podePedirBoletim(t);
    if (!pode.ok) return pode;
    const chat = this.chatDe(id);
    if (chat === null) return erro('Abra o chat da tarefa pra pedir o boletim.');
    const marca = this.porta.marcaNova();
    const envio = this.porta.enfileirar({
      tipo: 'boletim',
      destino: chat,
      origem: null,
      sobre: null,
      texto: textoDoPedidoDeBoletim(marca),
      marca,
    });
    e.boletim = { marca, envio: envio.id, mandado: false, vistoRodando: false, marcarProntaDepois };
    e.marcas.push(marca);
    this.envios.set(envio.id, { tipo: 'boletim', tarefa: id });
    this.porta.avisar();
    return ok(marca);
  }

  /** Toda marca de boletim emitida pra tarefa (o chat reaberto registra todas pra esconder os blocos). */
  marcasDoBoletim(id: TarefaId): readonly string[] {
    return [...(this.extras.get(id)?.marcas ?? [])];
  }

  /** Tem um pedido de boletim desta tarefa na Aprovação ou esperando a IA responder. */
  boletimPendente(id: TarefaId): boolean {
    return (this.extras.get(id)?.boletim ?? null) !== null;
  }

  /** Os campos que a janela cortou em cada boletim da tarefa, pelo número dele. */
  cortados(id: TarefaId): Readonly<Record<number, readonly CampoDaIa[]>> {
    return Object.fromEntries(this.extras.get(id)?.cortados ?? []);
  }

  /** Por que o último boletim pedido não veio; null se veio (ou nunca foi pedido). */
  boletimAusente(id: TarefaId): string | null {
    return this.extras.get(id)?.boletimAusente ?? null;
  }

  // ---------- olhar ----------

  /**
   * Uma passada do polling (ADR 0002): o vigia lê os chats abertos e o núcleo de tarefas decide os estados.
   * Aqui: o boletim pedido é lido quando a IA termina de responder, e os chats que esperavam a IA parar
   * podem fechar. O main chama de tempos em tempos.
   */
  async olhar(): Promise<PassadaDasTarefas> {
    const olhada = await this.vigia.olhar();
    const recados: string[] = [];
    for (const m of olhada.mudancas) {
      const recado = await this.aoMudar(m);
      if (recado !== null) recados.push(recado);
    }
    const fechar: ChatId[] = [];
    for (const id of [...this.fecharQuandoParar]) {
      const t = this.tarefas.pegar(id);
      const chat = this.chatDe(id);
      if (t === undefined || chat === null) {
        this.fecharQuandoParar.delete(id);
        continue;
      }
      if (podeDescarregar(t) && !this.esperandoBoletim(id)) {
        this.fecharQuandoParar.delete(id);
        fechar.push(chat);
      }
    }
    if (olhada.mudancas.length > 0 || recados.length > 0) this.porta.avisar();
    return { olhada, fechar, recados };
  }

  private async aoMudar(m: MudancaDeEstado): Promise<string | null> {
    const p = this.extras.get(m.tarefa)?.boletim ?? null;
    if (p === null || !p.mandado) return null;
    if (m.para === 'rodando' || m.para === 'travou') {
      p.vistoRodando = true;
      return null;
    }
    if (m.para !== 'aguardando' || !p.vistoRodando) return null;
    return this.receberBoletim(m.tarefa, p);
  }

  /** A IA terminou de responder ao pedido de boletim: extrai da última resposta e guarda no histórico. */
  private async receberBoletim(id: TarefaId, p: PedidoDeBoletim): Promise<string> {
    const e = this.extra(id);
    e.boletim = null;
    const titulo = tituloDaTarefa(this.tarefas.pegar(id)?.pedidoInicial ?? '');
    const chat = this.chatDe(id);
    const adaptador = chat === null ? undefined : this.porta.adaptador(chat);
    let resposta: string | null = null;
    let falhaDeLeitura: string | null = null;
    try {
      resposta = (await adaptador?.lerUltimaResposta()) ?? null;
    } catch (err) {
      falhaDeLeitura = mensagemDe(err);
    }
    let recado: string;
    const extraido =
      resposta === null
        ? erro<never>(`Não consegui ler a resposta${falhaDeLeitura === null ? '' : `: ${falhaDeLeitura}`}.`)
        : extrairBoletim(resposta, p.marca);
    if (extraido.ok) {
      const r = this.tarefas.registrarBoletim(id, extraido.valor.parte);
      if (r.ok) {
        e.cortados.set(r.valor.numero, extraido.valor.cortados);
        e.boletimAusente = null;
        const cortou = extraido.valor.cortados.length > 0 ? ' (a janela cortou campo grande)' : '';
        recado = `Boletim ${r.valor.numero} da tarefa "${titulo}" guardado${cortou}.`;
      } else {
        e.boletimAusente = r.erro;
        recado = `O boletim da tarefa "${titulo}" não foi guardado: ${r.erro}`;
      }
    } else {
      e.boletimAusente = extraido.erro;
      recado = `O boletim da tarefa "${titulo}" não veio: ${extraido.erro}`;
    }
    if (p.marcarProntaDepois) {
      const r = this.tarefas.marcarPronta(id);
      if (r.ok) recado += ' Tarefa marcada como pronta.';
    }
    return recado;
  }

  // ---------- a Aprovação (o Nucleo chama) ----------

  /** O Vitin aprovou um envio da v2. Erro deixa o envio na fila. */
  async aprovar(envio: EnvioPendente): Promise<Resultado<void>> {
    const dono = this.envios.get(envio.id);
    if (dono === undefined) return erro('Esse envio não vale mais.');
    switch (dono.tipo) {
      case 'boletim':
        return this.mandarPedidoDeBoletim(envio, dono.tarefa);
      case 'boletim-do-coordenador':
        return this.mandarPedidoDoCoordenador(envio);
      case 'pacote-do-coordenador':
        return this.anexarPacote(envio, dono.pacote);
      case 'tarefa-nova': {
        const r = this.criarTarefa(dono.nova);
        if (!r.ok) return r;
        this.envios.delete(envio.id);
        return OK;
      }
      default:
        return dono satisfies never;
    }
  }

  /** O Vitin recusou um envio da v2 (já saiu da fila). */
  recusado(envio: EnvioPendente): void {
    const dono = this.envios.get(envio.id);
    this.envios.delete(envio.id);
    if (dono === undefined) return;
    switch (dono.tipo) {
      case 'boletim': {
        const e = this.extra(dono.tarefa);
        const p = e.boletim;
        if (p === null || p.envio !== envio.id) return;
        e.boletim = null;
        // Ele pediu pronta e não quis gastar a mensagem do boletim: fica pronta sem boletim.
        if (p.marcarProntaDepois) this.tarefas.marcarPronta(dono.tarefa);
        break;
      }
      case 'boletim-do-coordenador':
        // Recusou gastar a mensagem do coordenador que sai: o novo recebe o último boletim guardado.
        if (this.troca?.envio === envio.id) this.irProPacote();
        break;
      case 'pacote-do-coordenador':
        // Recusou o arquivo: na troca, o crachá fica onde estava.
        if (this.troca?.envio === envio.id) this.troca = null;
        break;
      case 'tarefa-nova':
        break;
      default:
        dono satisfies never;
    }
    this.porta.avisar();
  }

  /** O Nucleo anotou a decisão do Vitin sobre um envio da v2 (com o número dela no registro). */
  decisaoAnotada(envio: EnvioPendente, numero: number): void {
    if (envio.tipo === 'pacote-do-coordenador') this.decisoesDoPacote.add(numero);
  }

  /** O que o envio da v2 é, nas palavras da janela (vai pro registro de decisões). */
  descrever(envio: EnvioPendente): string {
    const dono = this.envios.get(envio.id);
    const destino = this.porta.nome(envio.destino);
    switch (dono?.tipo) {
      case 'boletim':
        return `pedido de boletim da tarefa "${tituloDaTarefa(this.tarefas.pegar(dono.tarefa)?.pedidoInicial ?? '')}"`;
      case 'boletim-do-coordenador':
        return `pedido de boletim do coordenador ${destino}, pra passar o crachá`;
      case 'pacote-do-coordenador':
        return dono.pacote.como === 'passar'
          ? `passar o crachá de coordenador pra ${destino} (arquivo do coordenador)`
          : `atualização pro coordenador ${destino}`;
      case 'tarefa-nova':
        return `tarefa nova pedida pelo coordenador ${this.porta.nome(dono.de)}: "${tituloDaTarefa(dono.nova.pedido)}" (${dono.nova.ia})`;
      case undefined:
        return `${envio.tipo} pra ${destino}`;
      default:
        return dono satisfies never;
    }
  }

  private async mandarPedidoDeBoletim(envio: EnvioPendente, id: TarefaId): Promise<Resultado<void>> {
    const t = this.tarefas.pegar(id);
    const e = this.extras.get(id);
    if (t === undefined || e === undefined || e.boletim === null || e.boletim.envio !== envio.id) {
      return erro('Esse pedido de boletim não vale mais.');
    }
    // Entre pedir e aprovar, o Vitin pode ter escrito na tarefa: o pedido só vai com a vez dele.
    const pode = podePedirBoletim(t);
    if (!pode.ok) return erro(`${pode.erro} O pedido continua na fila.`);
    const chat = this.chatDe(id);
    const adaptador = chat === null ? undefined : this.porta.adaptador(chat);
    if (chat !== envio.destino || adaptador === undefined) return erro('O chat da tarefa fechou.');
    try {
      await adaptador.escrever(envio.texto);
      await adaptador.enviar();
    } catch (err) {
      return erro(`Não consegui mandar o pedido de boletim: ${mensagemDe(err)}. O pedido continua na fila.`);
    }
    e.boletim.mandado = true;
    e.boletim.envio = null;
    this.envios.delete(envio.id);
    return OK;
  }

  // ---------- o coordenador ----------

  coordenador(): ChatId | null {
    return this.coordenadorAtual;
  }

  /** O objetivo é escrito pelo Vitin e vai inteiro pra todo coordenador. */
  definirObjetivo(texto: string): Resultado<void> {
    const t = texto.trim();
    if (t.length > LIMITE_DO_OBJETIVO) return erro(`O objetivo passou de ${LIMITE_DO_OBJETIVO} caracteres.`);
    this.objetivoAtual = t;
    this.porta.avisar();
    return OK;
  }

  situacaoDoCoordenador(): SituacaoDoCoordenador {
    const t = this.troca;
    return {
      chat: this.coordenadorAtual,
      objetivo: this.objetivoAtual,
      boletins: [...this.historicoDoCoordenador],
      troca:
        t === null
          ? null
          : { de: t.de, para: t.para, fase: t.fase === 'boletim' && t.envio === null ? 'esperando-boletim' : t.fase },
      temNovidade: this.coordenadorAtual !== null && this.temNovidade(),
    };
  }

  /**
   * Passa o crachá de coordenador pra um chat da mesa (sem linha e que não é de tarefa). Se há um coordenador
   * aberto, primeiro o boletim dele vai pedido pela Aprovação; quando ele responde (ou se o Vitin recusar, ou
   * ele cair), o arquivo do novo vem pra Aprovação. Aprovar o arquivo abre conversa nova no chat e anexa, sem
   * enviar. Só aí o crachá muda. Devolve o recado pro Vitin.
   */
  passarCracha(para: ChatId): Resultado<string> {
    const nome = this.porta.nome(para);
    if (this.troca !== null)
      return erro('Já tem uma troca de crachá em andamento: aprove ou recuse o que está na Aprovação.');
    if (para === this.coordenadorAtual) return erro(`${nome} já é o coordenador.`);
    if (this.porta.adaptador(para) === undefined) return erro(`${nome} está fechado.`);
    if (this.tarefaDoChat(para) !== null) return erro(`${nome} é chat de tarefa: não pode ser o coordenador.`);
    if (this.porta.temLinha(para))
      return erro(`${nome} está ligado por linha. O coordenador fica fora das linhas: desligue as linhas dele antes.`);
    const de = this.coordenadorAtual;
    this.troca = { de, para, fase: 'pacote', envio: null, boletimNovo: null };
    if (de !== null && this.porta.adaptador(de) !== undefined) {
      const marca = this.porta.marcaNova();
      const envio = this.porta.enfileirar({
        tipo: 'boletim-do-coordenador',
        destino: de,
        origem: null,
        sobre: para,
        texto: pedirBoletimDoCoordenador(marca),
        marca,
      });
      this.troca.fase = 'boletim';
      this.troca.envio = envio.id;
      this.envios.set(envio.id, { tipo: 'boletim-do-coordenador' });
      this.marcasNoChat(de).push(marca);
      this.porta.avisar();
      return ok(
        `Pedido de boletim pro coordenador ${this.porta.nome(de)} na Aprovação. Quando ele responder, o arquivo pra ${nome} vem pra Aprovação.`,
      );
    }
    this.irProPacote();
    return ok(`O arquivo do coordenador pra ${nome} está na Aprovação.`);
  }

  /** Manda pro coordenador só o que mudou (boletins, estados, decisões, objetivo), anexado e sem enviar, pela Aprovação. */
  atualizarCoordenador(): Resultado<string> {
    const chat = this.coordenadorAtual;
    if (chat === null) return erro('Ainda não tem coordenador: passe o crachá pra um chat primeiro.');
    if (this.troca !== null) return erro('Tem uma troca de crachá em andamento.');
    if (this.porta.adaptador(chat) === undefined) return erro(`O coordenador (${this.porta.nome(chat)}) está fechado.`);
    if (!this.temNovidade()) return erro('Nada novo pro coordenador desde o último arquivo.');
    for (const [id, d] of this.envios) {
      if (d.tipo === 'pacote-do-coordenador' && d.pacote.como === 'atualizar')
        return erro(`Já tem uma atualização pro coordenador na Aprovação (${id}).`);
    }
    this.enfileirarPacote('atualizar', chat);
    return ok(`Atualização pro coordenador ${this.porta.nome(chat)} na Aprovação.`);
  }

  /**
   * Procura blocos [[TAREFA]] na última resposta do coordenador e põe cada um na Aprovação. O main chama de
   * tempos em tempos e também pode pedir uma leitura manual. Devolve recados (pedido que não deu pra ler).
   */
  async varrerCoordenador(): Promise<readonly string[]> {
    const chat = this.coordenadorAtual;
    const codigo = this.codigoDeTarefa;
    if (chat === null || codigo === null) return [];
    const adaptador = this.porta.adaptador(chat);
    if (adaptador === undefined) return [];
    let resposta: string | null;
    try {
      // Um bloco fechado já é uma solicitação completa, mesmo que a IA continue escrevendo depois dele.
      // O parser só aceita as marcas atuais e abertura/fechamento completos; enquanto não houver resposta,
      // a próxima varredura tenta de novo.
      resposta = await adaptador.lerUltimaResposta();
    } catch {
      return []; // fica pra próxima; a saúde do adaptador aparece no semáforo
    }
    // A leitura deu tempo pro crachá mudar.
    if (resposta === null || chat !== this.coordenadorAtual || codigo !== this.codigoDeTarefa) return [];
    const recados: string[] = [];
    let novosPedidos = 0;
    for (const bloco of acharTarefas(resposta, codigo)) {
      if (this.tarefasVistas.has(bloco)) continue;
      this.tarefasVistas.add(bloco);
      const r = lerPedidoDeTarefa(bloco);
      if (!r.ok) {
        recados.push(`O coordenador pediu uma tarefa que a janela não entendeu: ${r.erro}`);
        continue;
      }
      const envio = this.porta.enfileirar({
        tipo: 'tarefa-nova',
        destino: chat,
        origem: chat,
        sobre: null,
        texto: tarefaNovaEmTexto(r.valor, this.porta.nome(chat)),
        marca: null,
      });
      this.envios.set(envio.id, { tipo: 'tarefa-nova', nova: r.valor, de: chat });
      novosPedidos += 1;
    }
    if (novosPedidos > 0 || recados.length > 0) this.porta.avisar();
    return recados;
  }

  /** O pedido do boletim do coordenador que sai foi aprovado: escreve, envia e espera a resposta (sem travar o OK). */
  private async mandarPedidoDoCoordenador(envio: EnvioPendente): Promise<Resultado<void>> {
    const t = this.troca;
    if (t === null || t.envio !== envio.id || t.de !== envio.destino || envio.marca === null)
      return erro('Esse pedido de boletim não vale mais.');
    const adaptador = this.porta.adaptador(envio.destino);
    if (adaptador === undefined) return erro(`${this.porta.nome(envio.destino)} está fechado.`);
    let respostaAntes: string | null;
    try {
      respostaAntes = await adaptador.lerUltimaResposta();
      await adaptador.escrever(envio.texto);
      await adaptador.enviar();
    } catch (e) {
      return erro(`Não consegui mandar o pedido de boletim: ${mensagemDe(e)}. O pedido continua na fila.`);
    }
    this.envios.delete(envio.id);
    t.envio = null;
    const marca = envio.marca;
    const espera = this.esperarBoletimDoCoordenador(t, envio.destino, adaptador, marca, respostaAntes);
    const acompanhada = espera.finally(() => this.vigias.delete(acompanhada));
    acompanhada.catch(() => undefined);
    this.vigias.add(acompanhada);
    return OK;
  }

  private async esperarBoletimDoCoordenador(
    t: Troca,
    de: ChatId,
    adaptador: Adaptador,
    marca: string,
    respostaAntes: string | null,
  ): Promise<void> {
    const fim = await vigiarAteTerminar({
      adaptador,
      terminou: (r) => extrairBoletimDoCoordenador(r, marca).ok,
      respostaAntes,
      relogio: this.porta.relogio,
      opcoes: this.porta.opcoesVigia,
      // A troca acabou de outro jeito (o coordenador fechou e a troca seguiu sem ele).
      cancelado: () => this.troca !== t || t.fase !== 'boletim',
    });
    if (this.troca !== t || t.fase !== 'boletim') return;
    const r = fim.texto === null ? null : extrairBoletimDoCoordenador(fim.texto, marca);
    if (r?.ok) {
      t.boletimNovo = this.historicoDoCoordenador.length + 1;
      this.historicoDoCoordenador.push(
        Object.freeze({
          numero: this.historicoDoCoordenador.length + 1,
          feitoEm: this.porta.relogio.agora(),
          por: this.porta.nome(de),
          coordenador: Object.freeze({ ...r.valor.parte }),
          registroAte: this.porta.registro.ultimo,
        }),
      );
    }
    // Sem o bloco (parou sem marca, tempo esgotado): o coordenador caiu, vai o último boletim guardado.
    this.irProPacote();
  }

  /** A troca passa pra fase do arquivo do novo coordenador. */
  private irProPacote(): void {
    const t = this.troca;
    if (t === null) return;
    t.fase = 'pacote';
    t.envio = null;
    if (this.porta.adaptador(t.para) === undefined) {
      // O chat que ia receber fechou no meio da troca.
      this.troca = null;
      this.porta.avisar();
      return;
    }
    t.envio = this.enfileirarPacote('passar', t.para, t);
  }

  /**
   * Monta o arquivo do coordenador e põe na Aprovação. Na troca, o boletim que vai é o último do histórico:
   * se o coordenador que sai acabou de escrever, é o dele; se ele caiu, é o último guardado, e o registro vai
   * inteiro desde ele (decidido pelo Vitin em 17/12).
   */
  private enfileirarPacote(como: 'passar' | 'atualizar', para: ChatId, troca: Troca | null = null): string {
    const codigoDeTarefa = como === 'passar' ? this.porta.marcaNova() : (this.codigoDeTarefa ?? this.porta.marcaNova());
    const ultimo = this.historicoDoCoordenador.at(-1) ?? null;
    const anterior =
      como === 'atualizar' || ultimo === null
        ? null
        : { boletim: ultimo, guardado: troca?.boletimNovo !== ultimo.numero };
    const todas = this.porta.registro.todas();
    const desde = como === 'atualizar' ? (this.entregue?.registroAte ?? 0) : (ultimo?.registroAte ?? 0);
    const decisoes = como === 'atualizar' ? todas.slice(desde) : this.porta.registro.proCoordenador(desde);
    const registro =
      como === 'atualizar' && decisoes.length === 0
        ? 'Nenhuma decisão nova.'
        : registroEmTexto(decisoes, todas.length - decisoes.length - (como === 'atualizar' ? desde : 0), this.hora);
    const impressoes = new Map(this.tarefas.todas().map((t) => [t.id, this.impressao(t)]));
    const tarefas = this.tarefas
      .todas()
      .filter((t) => como === 'passar' || this.entregue?.tarefas.get(t.id) !== impressoes.get(t.id))
      .map((t) => tarefaProCoordenador(t, this.tarefas.ultimoBoletim(t.id)));
    const objetivo = como === 'passar' || this.entregue?.objetivo !== this.objetivoAtual ? this.objetivoAtual : null;
    const texto = pacoteDoCoordenador({
      como,
      codigoDeTarefa,
      objetivo,
      anterior,
      primeiro: !this.jaTeveCoordenador,
      registro,
      tarefas,
      hora: this.hora,
    });
    const envio = this.porta.enfileirar({
      tipo: 'pacote-do-coordenador',
      destino: para,
      origem: null,
      sobre: null,
      texto,
      marca: null,
    });
    const entregue: Entregue = {
      registroAte: this.porta.registro.ultimo,
      objetivo: this.objetivoAtual,
      tarefas: impressoes,
    };
    this.envios.set(envio.id, { tipo: 'pacote-do-coordenador', pacote: { como, para, codigoDeTarefa, entregue } });
    this.porta.avisar();
    return envio.id;
  }

  /** O arquivo foi aprovado: na troca, abre conversa nova no chat e anexa; na atualização, só anexa. Nunca envia. */
  private async anexarPacote(envio: EnvioPendente, p: PacotePendente): Promise<Resultado<void>> {
    const adaptador = this.porta.adaptador(p.para);
    if (adaptador === undefined) return erro(`${this.porta.nome(p.para)} está fechado.`);
    if (p.como === 'passar') {
      if (this.troca === null || this.troca.envio !== envio.id) return erro('Essa troca de crachá não vale mais.');
      if (this.porta.temLinha(p.para))
        return erro(`${this.porta.nome(p.para)} está ligado por linha: desligue as linhas dele antes.`);
    } else if (p.para !== this.coordenadorAtual) return erro('Esse chat não é mais o coordenador.');
    try {
      if (p.como === 'passar') await adaptador.abrirConversaNova();
      await adaptador.anexar({ nome: `coordenador-${this.porta.sufixoDeArquivo()}.txt`, conteudo: envio.texto });
    } catch (e) {
      return erro(`Não consegui anexar o arquivo do coordenador em ${this.porta.nome(p.para)}: ${mensagemDe(e)}`);
    }
    this.envios.delete(envio.id);
    this.entregue = p.entregue;
    if (p.como === 'passar') {
      this.coordenadorAtual = p.para;
      this.jaTeveCoordenador = true;
      this.codigoDeTarefa = p.codigoDeTarefa;
      this.tarefasVistas.clear();
      this.troca = null;
    }
    this.porta.avisar();
    return OK;
  }

  /** O chat do coordenador (ou de quem ia receber o crachá) fechou. */
  private coordenadorFechou(chat: ChatId): void {
    const t = this.troca;
    if (t !== null && t.para === chat) {
      if (t.envio !== null) this.esquecerEnvio(t.envio);
      this.troca = null;
    } else if (t !== null && t.de === chat && t.fase === 'boletim') {
      // O coordenador que sai caiu antes de escrever o boletim: o novo recebe o último guardado.
      if (t.envio !== null) this.esquecerEnvio(t.envio);
      this.irProPacote();
    }
    if (chat === this.coordenadorAtual) {
      this.coordenadorAtual = null;
      this.codigoDeTarefa = null;
      this.entregue = null;
      for (const [id, d] of this.envios) {
        if (d.tipo === 'pacote-do-coordenador' && d.pacote.como === 'atualizar') this.esquecerEnvio(id);
        if (d.tipo === 'tarefa-nova' && d.de === chat) this.esquecerEnvio(id);
      }
    }
    this.marcasDoCoordenador.delete(chat);
  }

  private temNovidade(): boolean {
    const e = this.entregue;
    if (e === null) return true;
    if (e.objetivo !== this.objetivoAtual) return true;
    const decisoesNovas = this.porta.registro.todas().slice(e.registroAte);
    if (decisoesNovas.some((d) => !this.decisoesDoPacote.has(d.numero))) return true;
    const todas = this.tarefas.todas();
    return todas.length !== e.tarefas.size || todas.some((t) => e.tarefas.get(t.id) !== this.impressao(t));
  }

  /** O que muda numa tarefa e interessa ao coordenador: estado, trocas e o último boletim. */
  private impressao(t: Tarefa): string {
    return `${t.estado}|${t.trocas}|${this.tarefas.ultimoBoletim(t.id)?.numero ?? 0}`;
  }

  private marcasNoChat(chat: ChatId): string[] {
    let lista = this.marcasDoCoordenador.get(chat);
    if (lista === undefined) {
      lista = [];
      this.marcasDoCoordenador.set(chat, lista);
    }
    return lista;
  }

  // ---------- pedaços ----------

  private extra(id: TarefaId): Extra {
    let e = this.extras.get(id);
    if (e === undefined) {
      e = { chat: null, boletim: null, marcas: [], cortados: new Map(), boletimAusente: null };
      this.extras.set(id, e);
    }
    return e;
  }

  /** O boletim foi mandado e a resposta ainda não foi lida: o chat não pode fechar. */
  private esperandoBoletim(id: TarefaId): boolean {
    return this.extras.get(id)?.boletim?.mandado ?? false;
  }

  private esquecerEnvio(id: string): void {
    this.envios.delete(id);
    this.porta.tirarDaFila(id);
  }
}
