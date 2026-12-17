// Tarefas da v2. Cada tarefa é um chat novo numa IA, com estado visto de fora (ADR 0002) e um histórico de
// boletins que só acrescenta (ADR 0001). Aqui só se decide e se guarda: quem olha os chats de tempos em
// tempos, abre, fecha e manda mensagem é a janela. Não é a fila de aprovação (fila.ts); o limite de tarefas
// rodando ao mesmo tempo fica com o coordenador (thread G).
import { randomUUID } from 'node:crypto';
import { ESTABILIDADE_DA_TROCA_MS, type Leitura } from './memoria';
import type {
  Adaptador,
  Boletim,
  EstadoDaTarefa,
  IaId,
  NovaTarefa,
  ParteDaIa,
  ParteDaJanela,
  Relogio,
  Resultado,
  Tarefa,
  TarefaId,
} from './tipos';

export interface OpcoesTarefas {
  /** Rodando sem texto novo por mais que isso vira "travou". Vale pra toda IA que não tem limite próprio. */
  readonly limiteTravouMs: number;
  /** Limite de uma IA em particular (o raciocínio de cada site demora diferente). Sem entrada, vale o geral. */
  readonly limiteTravouPorIaMs?: Readonly<Partial<Record<IaId, number>>>;
  /** Quanto a IA precisa ficar parada, sem texto novo, pra tarefa ir pra "aguardando". */
  readonly estabilidadeMs: number;
}

export const OPCOES_PADRAO_TAREFAS: OpcoesTarefas = {
  // Escolhido pelo Vitin (17/12), sem medir: o raciocínio deixa o botão de parar aceso e o texto da resposta
  // vazio. Quando ele medir logado quanto cada site fica quieto, ajusta por IA em `limiteTravouPorIaMs`.
  limiteTravouMs: 300_000,
  estabilidadeMs: ESTABILIDADE_DA_TROCA_MS,
};

/**
 * Tamanho máximo da parte da IA, em caracteres (~4 por token, ver custo.ts): cada campo e os três juntos.
 * Dez boletins cheios dão uns 3 mil tokens pro coordenador. Quem corta e avisa que cortou é a thread E;
 * aqui o histórico só recusa o que passou.
 */
export const LIMITE_POR_CAMPO = 500;
export const LIMITE_DA_PARTE_DA_IA = 1200;

const CAMPOS_DA_IA: readonly (keyof ParteDaIa)[] = ['pedido', 'entregue', 'falta'];

type Mutavel<T> = { -readonly [K in keyof T]: T[K] };

/** O último que a janela viu no chat da tarefa. */
interface Vista {
  readonly gerando: boolean;
  readonly pergunta: string | null;
  readonly resposta: string | null;
}

interface Interna {
  readonly dados: Mutavel<Tarefa>;
  /** null = a próxima olhada só marca o que está na tela (chat reaberto). */
  ultima: Vista | null;
  /** Desde quando o texto (pergunta ou resposta) não muda. */
  textoDesde: number;
  /** Desde quando a IA não está gerando; null enquanto gera. */
  paradoDesde: number | null;
  /** A última troca contada, pra não contar a mesma duas vezes. */
  parContado: string | null;
  readonly boletins: Boletim[];
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const erro = <T>(mensagem: string): Resultado<T> => ({ ok: false, erro: mensagem });

const CONVERSA_VAZIA: Vista = { gerando: false, pergunta: null, resposta: null };

/**
 * As tarefas e o estado de cada uma. O estado muda só por três caminhos:
 * - a janela começa a tarefa (`iniciar`: na fila → rodando);
 * - a janela olha o chat (`observar`): rodando, aguardando, travou, e sair de pronta;
 * - o Vitin marca (`marcarPronta`). O boletim da IA nunca muda o estado: se ela diz "concluído" e a janela
 *   vê gerando, vale a janela.
 *
 * Regras decididas na construção (falta o Vitin confirmar):
 * - Marcar pronta só com a IA parada (aguardando ou travou): enquanto ela gera, o texto novo tiraria a
 *   tarefa de pronta na olhada seguinte.
 * - Sai de pronta quando o texto da conversa muda ou a IA começa a gerar de novo. Pedir o boletim também é
 *   uma troca: quem pede o boletim deve pedir antes de marcar pronta.
 * - Se o chat da tarefa mostra outra conversa (o endereço não bate), a olhada é ignorada.
 * - Chat reaberto: a primeira olhada só marca o que está na tela. O site pode mostrar o mesmo texto de outro
 *   jeito depois de recarregar, e isso não é troca nova.
 */
export class Tarefas {
  private readonly tarefas = new Map<TarefaId, Interna>();
  private readonly opcoes: OpcoesTarefas;

  constructor(
    private readonly relogio: Relogio,
    opcoes: Partial<OpcoesTarefas> = {},
    private readonly gerarId: () => string = randomUUID,
  ) {
    this.opcoes = { ...OPCOES_PADRAO_TAREFAS, ...opcoes };
  }

  /** Cria a tarefa na fila. O chat só abre quando a janela chama `iniciar`. */
  criar(nova: NovaTarefa): Resultado<Tarefa> {
    const pedido = nova.pedido.trim();
    if (pedido === '') return erro('A tarefa precisa de um pedido.');
    const id = this.gerarId();
    if (this.tarefas.has(id)) return erro(`Já existe uma tarefa ${id}.`);
    const agora = this.relogio.agora();
    const t: Interna = {
      dados: {
        id,
        ia: nova.ia,
        modelo: nova.modelo,
        forca: nova.forca,
        pedidoInicial: pedido,
        endereco: null,
        estado: 'na-fila',
        estadoDesde: agora,
        trocas: 0,
        criadaEm: agora,
        chatAberto: false,
        vistaEm: null,
      },
      ultima: null,
      textoDesde: agora,
      paradoDesde: null,
      parContado: null,
      boletins: [],
    };
    this.tarefas.set(id, t);
    return ok(foto(t));
  }

  /** A janela abriu a conversa nova e mandou o pedido: na fila → rodando. A conversa começa vazia. */
  iniciar(id: TarefaId): Resultado<Tarefa> {
    const t = this.tarefas.get(id);
    if (t === undefined) return naoExiste(id);
    if (t.dados.estado !== 'na-fila') return erro('A tarefa já começou.');
    const agora = this.relogio.agora();
    t.dados.chatAberto = true;
    t.ultima = CONVERSA_VAZIA;
    t.paradoDesde = agora;
    this.mudar(t, 'rodando', agora);
    return ok(foto(t));
  }

  /**
   * O que a janela leu agora no chat da tarefa (ver `lerChatDaTarefa`). Tarefa sem chat aberto não muda:
   * fica o último estado visto.
   */
  observar(id: TarefaId, leitura: Leitura): Resultado<Tarefa> {
    const t = this.tarefas.get(id);
    if (t === undefined) return naoExiste(id);
    const d = t.dados;
    if (!d.chatAberto || d.estado === 'na-fila') return ok(foto(t));
    if (d.endereco !== null && leitura.conversa !== d.endereco) return ok(foto(t));
    const agora = this.relogio.agora();
    if (d.endereco === null && leitura.conversa !== null) d.endereco = leitura.conversa;
    d.vistaEm = agora;

    const vista: Vista = { gerando: leitura.gerando, pergunta: leitura.pergunta, resposta: leitura.resposta };
    const antes = t.ultima;
    t.ultima = vista;
    if (antes === null) {
      // Chat reaberto: só marca o que está na tela.
      t.textoDesde = agora;
      t.paradoDesde = vista.gerando ? null : agora;
      return ok(foto(t));
    }

    const textoMudou = vista.pergunta !== antes.pergunta || vista.resposta !== antes.resposta;
    const comecouAGerar = vista.gerando && !antes.gerando;
    if (textoMudou) t.textoDesde = agora;
    if (vista.gerando) t.paradoDesde = null;
    else if (t.paradoDesde === null) t.paradoDesde = agora;

    switch (d.estado) {
      case 'rodando':
        if (vista.gerando) {
          if (agora - t.textoDesde >= this.limiteDe(d.ia)) this.mudar(t, 'travou', agora);
        } else if (this.parou(t, agora)) this.terminarTroca(t, vista, agora);
        break;
      case 'travou':
        if (textoMudou) this.mudar(t, 'rodando', agora);
        else if (!vista.gerando && this.parou(t, agora)) this.terminarTroca(t, vista, agora);
        break;
      case 'aguardando':
        if (vista.gerando || textoMudou) this.mudar(t, 'rodando', agora);
        break;
      case 'pronta':
        // O Vitin escreveu na tarefa pronta: volta pra rodando.
        if (comecouAGerar || textoMudou) this.mudar(t, 'rodando', agora);
        break;
    }
    return ok(foto(t));
  }

  /** Só o Vitin marca. */
  marcarPronta(id: TarefaId): Resultado<Tarefa> {
    const t = this.tarefas.get(id);
    if (t === undefined) return naoExiste(id);
    switch (t.dados.estado) {
      case 'na-fila':
        return erro('A tarefa ainda está na fila.');
      case 'rodando':
        return erro('A IA ainda está respondendo. Espere ela parar pra marcar como pronta.');
      case 'pronta':
        return ok(foto(t));
      case 'aguardando':
      case 'travou':
        this.mudar(t, 'pronta', this.relogio.agora());
        return ok(foto(t));
    }
  }

  /** A janela fechou o chat da tarefa (libera RAM). O estado fica o último visto. */
  fecharChat(id: TarefaId): Resultado<Tarefa> {
    const t = this.tarefas.get(id);
    if (t === undefined) return naoExiste(id);
    t.dados.chatAberto = false;
    return ok(foto(t));
  }

  /** A janela reabriu o chat da tarefa na conversa dela. A primeira olhada depois disso só marca a tela. */
  abrirChat(id: TarefaId): Resultado<Tarefa> {
    const t = this.tarefas.get(id);
    if (t === undefined) return naoExiste(id);
    if (t.dados.estado === 'na-fila') return erro('A tarefa ainda está na fila: ela abre quando começar.');
    if (!t.dados.chatAberto) {
      t.dados.chatAberto = true;
      t.ultima = null;
    }
    return ok(foto(t));
  }

  /**
   * Guarda a parte da IA num boletim novo, com o que a janela vê agora. Não apaga os anteriores e não muda
   * o estado. Recusa campo ou parte acima do limite: cortar (e dizer que cortou) é de quem extrai.
   * O pedido do boletim também é uma troca: registre depois que a janela contou essa troca (a tarefa voltou
   * pra aguardando), senão o boletim já nasce desatualizado.
   */
  registrarBoletim(id: TarefaId, parte: ParteDaIa): Resultado<Boletim> {
    const t = this.tarefas.get(id);
    if (t === undefined) return naoExiste(id);
    if (t.dados.estado === 'na-fila') return erro('A tarefa ainda está na fila: não tem conversa.');
    let total = 0;
    for (const campo of CAMPOS_DA_IA) {
      const tamanho = parte[campo].length;
      if (tamanho > LIMITE_POR_CAMPO)
        return erro(`O campo ${campo} passou do limite (${tamanho} de ${LIMITE_POR_CAMPO} caracteres).`);
      total += tamanho;
    }
    if (total > LIMITE_DA_PARTE_DA_IA)
      return erro(`A parte da IA passou do limite (${total} de ${LIMITE_DA_PARTE_DA_IA} caracteres).`);
    const { id: _id, ...janela } = t.dados;
    const boletim: Boletim = Object.freeze({
      tarefa: id,
      numero: t.boletins.length + 1,
      feitoNaTroca: t.dados.trocas,
      feitoEm: this.relogio.agora(),
      janela: Object.freeze(janela satisfies ParteDaJanela),
      // Só os três campos fixos: nada que venha a mais junto entra no boletim.
      ia: Object.freeze({ pedido: parte.pedido, entregue: parte.entregue, falta: parte.falta }),
    });
    t.boletins.push(boletim);
    return ok(boletim);
  }

  pegar(id: TarefaId): Tarefa | undefined {
    const t = this.tarefas.get(id);
    return t === undefined ? undefined : foto(t);
  }

  /** Na ordem em que foram criadas. */
  todas(): readonly Tarefa[] {
    return [...this.tarefas.values()].map(foto);
  }

  /** O histórico de boletins da tarefa, do primeiro ao último. */
  boletins(id: TarefaId): readonly Boletim[] {
    return [...(this.tarefas.get(id)?.boletins ?? [])];
  }

  ultimoBoletim(id: TarefaId): Boletim | null {
    return this.tarefas.get(id)?.boletins.at(-1) ?? null;
  }

  private limiteDe(ia: IaId): number {
    return this.opcoes.limiteTravouPorIaMs?.[ia] ?? this.opcoes.limiteTravouMs;
  }

  /** A IA parou e o texto ficou parado pelo tempo de estabilidade, contando desde que o estado mudou. */
  private parou(t: Interna, agora: number): boolean {
    const desde = Math.max(t.dados.estadoDesde, t.textoDesde, t.paradoDesde ?? agora);
    return agora - desde >= this.opcoes.estabilidadeMs;
  }

  /** A IA terminou de responder: conta a troca, se for nova, e a vez é do Vitin. */
  private terminarTroca(t: Interna, vista: Vista, agora: number): void {
    const p = par(vista);
    if (p !== null && p !== t.parContado) {
      t.dados.trocas++;
      t.parContado = p;
    }
    this.mudar(t, 'aguardando', agora);
  }

  private mudar(t: Interna, estado: EstadoDaTarefa, agora: number): void {
    t.dados.estado = estado;
    t.dados.estadoDesde = agora;
    // Rodando de novo: o limite do travou conta a partir de agora.
    if (estado === 'rodando') t.textoDesde = agora;
  }
}

/** Uma troca é o par mensagem do Vitin + resposta. Sem resposta, não tem troca. */
function par(v: Vista): string | null {
  return v.resposta === null ? null : JSON.stringify([v.pergunta, v.resposta]);
}

function foto(t: Interna): Tarefa {
  return Object.freeze({ ...t.dados });
}

function naoExiste<T>(id: TarefaId): Resultado<T> {
  return erro(`A tarefa ${id} não existe.`);
}

/** O boletim foi feito numa troca que a tarefa já passou ("feito na troca 3 de 7"). */
export function boletimDesatualizado(boletim: Boletim, tarefa: Tarefa): boolean {
  return tarefa.trocas > boletim.feitoNaTroca;
}

/**
 * Lê o chat da tarefa numa olhada. Lê a resposta e a pergunta mesmo enquanto a IA gera: o "travou" depende
 * de ver o texto parado. Erro de leitura sobe pra quem chamou (fica pra próxima olhada).
 */
export async function lerChatDaTarefa(adaptador: Adaptador): Promise<Leitura> {
  const gerando = await adaptador.estaGerando();
  const resposta = await adaptador.lerUltimaResposta();
  const pergunta = await adaptador.lerUltimaPergunta();
  return { gerando, pergunta, resposta, conversa: adaptador.conversaAtual() };
}
