import { lerChatDaTarefa, type Tarefas } from './tarefas';
import type { Adaptador, EstadoDaTarefa, Relogio, TarefaId } from './tipos';

export interface OpcoesVigia {
  intervaloMs: number;
  tempoMaximoMs: number;
  /** Quanto tempo o texto precisa ficar parado pra valer como "acabou". */
  estabilidadeMs: number;
}

export const OPCOES_PADRAO_VIGIA: OpcoesVigia = {
  intervaloMs: 1000,
  tempoMaximoMs: 300000,
  estabilidadeMs: 3000,
};

export type ComoTerminou = 'marca' | 'parou-sem-marca' | 'tempo-esgotado' | 'cancelado';

export interface FimDaResposta {
  readonly como: ComoTerminou;
  readonly texto: string | null;
  readonly duracaoMs: number;
  readonly ultimoErro: string | null;
}

/** Espera a IA de destino terminar de responder: pela marca, ou pelo plano B (parou de gerar e o texto estabilizou). */
export async function vigiarAteTerminar(p: {
  adaptador: Adaptador;
  terminou: (resposta: string) => boolean;
  respostaAntes: string | null;
  relogio: Relogio;
  opcoes?: Partial<OpcoesVigia>;
  cancelado?: () => boolean;
}): Promise<FimDaResposta> {
  const { adaptador, relogio } = p;
  const o = { ...OPCOES_PADRAO_VIGIA, ...p.opcoes };
  const inicio = relogio.agora();
  let ultimoTexto: string | null = null;
  let textoDesde = inicio;
  let ultimoErro: string | null = null;

  const fim = (como: ComoTerminou): FimDaResposta => ({
    como,
    texto: ultimoTexto,
    duracaoMs: relogio.agora() - inicio,
    ultimoErro,
  });

  for (;;) {
    if (p.cancelado?.()) return fim('cancelado');

    try {
      const resposta = await adaptador.lerUltimaResposta();
      const gerando = await adaptador.estaGerando();
      // Sem isso a resposta velha da conversa viraria "resultado". Ter visto "gerando" não basta:
      // o site pode mostrar o botão de parar e desistir sem criar resposta nova.
      const nova = resposta !== null && resposta !== p.respostaAntes;
      if (nova) {
        if (resposta !== ultimoTexto) {
          ultimoTexto = resposta;
          textoDesde = relogio.agora();
        }
        const estavel = relogio.agora() - textoDesde >= o.estabilidadeMs;
        if (p.terminou(resposta) && (!gerando || estavel)) return fim('marca');
        if (!gerando && estavel) return fim('parou-sem-marca');
      }
    } catch (e) {
      ultimoErro = e instanceof Error ? e.message : String(e);
    }

    if (relogio.agora() - inicio >= o.tempoMaximoMs) return fim('tempo-esgotado');
    await relogio.esperar(o.intervaloMs);
  }
}

export interface OpcoesVigiaDeTarefas {
  /** De quanto em quanto tempo a janela olha os chats das tarefas (ADR 0002: poucos segundos). */
  intervaloMs: number;
}

export const OPCOES_PADRAO_VIGIA_DE_TAREFAS: OpcoesVigiaDeTarefas = { intervaloMs: 3000 };

export interface MudancaDeEstado {
  readonly tarefa: TarefaId;
  readonly de: EstadoDaTarefa;
  readonly para: EstadoDaTarefa;
}

/** O que uma olhada pelos chats das tarefas viu. */
export interface Olhada {
  /** Quantos chats foram lidos com sucesso. */
  readonly lidas: number;
  readonly mudancas: readonly MudancaDeEstado[];
  /** Leitura que falhou fica pra próxima olhada: o estado da tarefa não muda por causa de um erro. */
  readonly erros: readonly { readonly tarefa: TarefaId; readonly erro: string }[];
}

/**
 * O polling das tarefas (ADR 0002). A cada intervalo, olha só os chats que estão carregados e passa o que leu pra
 * `Tarefas.observar`, que decide o estado. Chat fechado não é vigiado (a tarefa guarda o último estado visto), e
 * tarefa na fila ainda não tem chat. A leitura é um chat de cada vez, pra não pesar a máquina.
 *
 * Diferente de `vigiarAteTerminar`, que espera UMA resposta terminar, este fica olhando enquanto a tarefa existir:
 * a vez do Vitin, a tarefa pronta que volta a rodar, o "travou".
 */
export class VigiaDeTarefas {
  private readonly opcoes: OpcoesVigiaDeTarefas;

  constructor(
    private readonly tarefas: Tarefas,
    /** O adaptador do chat da tarefa, ou undefined se o chat não está carregado agora. */
    private readonly adaptadorDe: (tarefa: TarefaId) => Adaptador | undefined,
    private readonly relogio: Relogio,
    opcoes: Partial<OpcoesVigiaDeTarefas> = {},
  ) {
    this.opcoes = { ...OPCOES_PADRAO_VIGIA_DE_TAREFAS, ...opcoes };
  }

  /** Uma passada por todos os chats carregados. */
  async olhar(): Promise<Olhada> {
    let lidas = 0;
    const mudancas: MudancaDeEstado[] = [];
    const erros: { tarefa: TarefaId; erro: string }[] = [];
    for (const t of this.tarefas.todas()) {
      if (!t.chatAberto || t.estado === 'na-fila') continue;
      const adaptador = this.adaptadorDe(t.id);
      if (adaptador === undefined) continue;
      try {
        const r = this.tarefas.observar(t.id, await lerChatDaTarefa(adaptador));
        if (!r.ok) {
          erros.push({ tarefa: t.id, erro: r.erro });
          continue;
        }
        lidas++;
        if (r.valor.estado !== t.estado) mudancas.push({ tarefa: t.id, de: t.estado, para: r.valor.estado });
      } catch (e) {
        erros.push({ tarefa: t.id, erro: e instanceof Error ? e.message : String(e) });
      }
    }
    return { lidas, mudancas, erros };
  }

  /** Olha de tempos em tempos até `cancelado()` dar true. `aoOlhar` recebe cada passada (a janela avisa a tela). */
  async rodar(cancelado: () => boolean, aoOlhar?: (olhada: Olhada) => void): Promise<void> {
    while (!cancelado()) {
      // Olha antes: `aoOlhar?.(await this.olhar())` não olharia nada quando não há quem escute.
      const olhada = await this.olhar();
      aoOlhar?.(olhada);
      if (cancelado()) return;
      await this.relogio.esperar(this.opcoes.intervaloMs);
    }
  }
}
