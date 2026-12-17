// Contrato compartilhado do núcleo. O núcleo não importa electron nem mexe em HTML:
// fala com cada site só pelas operações de Adaptador.

/** O site de um chat. Pode haver mais de um chat do mesmo site. */
export type IaId = 'claude' | 'chatgpt' | 'gemini';
export const IAS: readonly IaId[] = ['claude', 'chatgpt', 'gemini'];

/** Um chat aberto na mesa (claude-1, claude-2, gemini-1...). É a identidade em todo o núcleo. */
export type ChatId = string;

export type Modo = 'delegar' | 'comparar';

/**
 * O modo de cada grupo. Agente: o delegar, com crachá e mestre. Memória única: os chats do grupo "viram
 * um só"; a janela guarda cada troca e anexa o que falta na caixa do chat que o Vitin clicar. Não tem mestre.
 */
export type ModoDoGrupo = 'agente' | 'memoria-unica';

/** Uma linha liga dois chats: só troca mensagem quem está ligado. Pausada = existe, mas não repassa. */
export type EstadoLinha = 'ativa' | 'pausada';

export interface Linha {
  readonly a: ChatId;
  readonly b: ChatId;
  readonly estado: EstadoLinha;
}

/** Resposta do checarSaude(); alimenta o semáforo da interface. */
export type Saude = { readonly ok: true } | { readonly ok: false; readonly faltando: readonly string[] };

/** Um arquivo de texto pra anexar na caixa de um chat (é assim que a memória única chega nele). */
export interface ArquivoDeTexto {
  /** Precisa ser único na página: o adaptador confere pelo nome (sem a extensão) se o arquivo apareceu. */
  readonly nome: string;
  readonly conteudo: string;
}

/** Uma mensagem da conversa aberta num chat, lida da página. */
export interface MensagemDaConversa {
  /** Quem escreveu: o Vitin ou a IA. */
  readonly autor: 'usuario' | 'ia';
  readonly texto: string;
}

/** As operações que todo adaptador (um por chat, do site do chat) oferece. Só o adaptador toca no HTML. */
export interface Adaptador {
  readonly ia: IaId;
  abrirConversaNova(): Promise<void>;
  escrever(texto: string): Promise<void>;
  enviar(): Promise<void>;
  /** Só a última resposta da IA, nunca a página inteira. null quando a conversa ainda não tem resposta. */
  lerUltimaResposta(): Promise<string | null>;
  estaGerando(): Promise<boolean>;
  checarSaude(): Promise<Saude>;
  /** A última mensagem do Vitin na conversa (a pergunta). null quando a conversa ainda não tem nenhuma. */
  lerUltimaPergunta(): Promise<string | null>;
  /** Anexa o arquivo na caixa, sem enviar. Dá erro se o arquivo não aparecer na página. */
  anexar(arquivo: ArquivoDeTexto): Promise<void>;
  /**
   * A conversa aberta inteira, em ordem, lida da página (rolando, se o site só mostra um pedaço). Serve pra
   * levar uma conversa antiga pra memória única. Pode demorar: a página rola sozinha e volta pro fim.
   */
  lerConversa(): Promise<readonly MensagemDaConversa[]>;
  /**
   * Qual conversa está aberta, pelo endereço da página (o id da conversa); null numa conversa nova, que ainda
   * não tem endereço próprio. Serve pra memória única não confundir "abri outra conversa" com troca nova.
   */
  conversaAtual(): string | null;
}

export type Resultado<T> = { readonly ok: true; readonly valor: T } | { readonly ok: false; readonly erro: string };

// ---------- Estado: modo, linhas, grupos e mestres ----------

export interface FotoDoEstado {
  readonly modo: Modo;
  /** Os chats abertos, na ordem em que abriram. */
  readonly chats: readonly ChatId[];
  readonly linhas: readonly Linha[];
  /**
   * Cada grupo é um conjunto de chats ligados entre si (direto ou por outros). Cada grupo trabalha
   * sozinho e tem no máximo um mestre (quem está com o crachá daquele grupo). Chat sem linha não
   * está em grupo nenhum.
   */
  readonly grupos: readonly {
    readonly chats: readonly ChatId[];
    readonly mestre: ChatId | null;
    readonly modo: ModoDoGrupo;
  }[];
}

/** O que uma mudança de estado pede pro orquestrador fazer. O estado só decide; quem executa é o fluxo. */
export type Efeito =
  | { readonly tipo: 'abrir-conversa-nova'; readonly chat: ChatId }
  | {
      readonly tipo: 'pedir-contexto-de-entrada';
      readonly de: ChatId;
      readonly para: ChatId;
      readonly quanto: 'tudo' | 'necessario';
    }
  | { readonly tipo: 'instruir-mestre'; readonly chat: ChatId }
  /** Invalida toda marca emitida por esse chat ou que aponta pra ele. */
  | { readonly tipo: 'revogar-marcas'; readonly envolvendo: ChatId }
  /** Invalida as marcas entre os dois (o mestre de um pedindo ao outro), e só elas. */
  | { readonly tipo: 'revogar-marcas-entre'; readonly a: ChatId; readonly b: ChatId }
  /** Tira da fila todo envio que vem desse chat, vai pra ele ou é sobre ele. */
  | { readonly tipo: 'descartar-envios'; readonly envolvendo: ChatId }
  /** Tira da fila os envios entre os dois (de um pro outro, ou pra um sobre o outro). */
  | { readonly tipo: 'descartar-envios-entre'; readonly a: ChatId; readonly b: ChatId };

// ---------- Fila de aprovação ----------

/** Os envios do delegar (v1). */
export type TipoEnvioDoDelegar = 'instrucao' | 'pedir-contexto' | 'contexto' | 'pedido' | 'resultado';

/**
 * Os envios da v2 (tarefas e coordenador). Também esperam o OK do Vitin, mas nem todos escrevem e enviam:
 * - boletim: pede o boletim à IA da tarefa (escreve e envia no chat da tarefa).
 * - boletim-do-coordenador: pede o boletim ao coordenador que vai passar o crachá (escreve e envia).
 * - pacote-do-coordenador: anexa o arquivo do coordenador na caixa dele, sem enviar.
 * - tarefa-nova: o coordenador pediu uma tarefa; aprovar cria a tarefa (não escreve em chat nenhum).
 */
export type TipoEnvioDaV2 = 'boletim' | 'boletim-do-coordenador' | 'pacote-do-coordenador' | 'tarefa-nova';
export const TIPOS_DE_ENVIO_DA_V2: readonly TipoEnvioDaV2[] = [
  'boletim',
  'boletim-do-coordenador',
  'pacote-do-coordenador',
  'tarefa-nova',
];

export type TipoEnvio = TipoEnvioDoDelegar | TipoEnvioDaV2;

export function ehEnvioDaV2(tipo: TipoEnvio): tipo is TipoEnvioDaV2 {
  return (TIPOS_DE_ENVIO_DA_V2 as readonly string[]).includes(tipo);
}

/** Algo que a janela quer mandar por conta própria e que espera o OK do Vitin. */
export interface EnvioPendente {
  readonly id: string;
  readonly tipo: TipoEnvio;
  /** Chat onde o texto vai ser colado. */
  readonly destino: ChatId;
  /** De quem veio o conteúdo; null quando o texto é só da janela. */
  readonly origem: ChatId | null;
  /**
   * O outro chat de quem o envio trata, quando não é a origem (ex.: o pedido de contexto vai pro mestre,
   * mas é sobre quem acabou de entrar). Desligar a linha entre os dois descarta o envio.
   */
  readonly sobre: ChatId | null;
  /** Exatamente o que vai ser colado. É isso que a prévia mostra. */
  readonly texto: string;
  /** Marca do pedido a que este envio pertence, se houver. */
  readonly marca: string | null;
  readonly tokensEstimados: number;
}

// ---------- Tempo (injetado, pra teste rodar sem esperar de verdade) ----------

export interface Relogio {
  agora(): number;
  esperar(ms: number): Promise<void>;
}

// ---------- v2: tarefas e boletim ----------

/**
 * O estado de uma tarefa, visto de fora pela janela (ADR 0002). Na tela, sempre ícone + texto.
 * - na-fila: criada, esperando vaga pra abrir o chat.
 * - rodando: a IA está gerando.
 * - aguardando: a IA parou e a vez é do Vitin.
 * - travou: gerando, mas sem texto novo além do limite.
 * - pronta: só o Vitin marca.
 */
export type EstadoDaTarefa = 'na-fila' | 'rodando' | 'aguardando' | 'travou' | 'pronta';
export const ESTADOS_DA_TAREFA: readonly EstadoDaTarefa[] = ['na-fila', 'rodando', 'aguardando', 'travou', 'pronta'];

export type TarefaId = string;

/** O que o Vitin escolhe ao criar uma tarefa. Cada tarefa é um chat novo na IA escolhida. */
export interface NovaTarefa {
  readonly ia: IaId;
  /** Os nomes mudam de site pra site; o núcleo só guarda o que foi escolhido. */
  readonly modelo: string;
  readonly forca: string;
  readonly pedido: string;
}

/**
 * Parte do boletim que só a janela escreve: fatos vistos pelo adaptador ou escolhidos pelo Vitin (ADR 0001).
 * Na tela: "A janela viu".
 */
export interface ParteDaJanela {
  readonly ia: IaId;
  readonly modelo: string;
  readonly forca: string;
  /** O pedido de quando a tarefa foi criada. O atual pode ter mudado direto no chat (ver ParteDaIa.pedido). */
  readonly pedidoInicial: string;
  /** O id da conversa (do endereço da página); null até o site dar um endereço pra conversa nova. */
  readonly endereco: string | null;
  readonly estado: EstadoDaTarefa;
  readonly estadoDesde: number;
  /** Quantas trocas (mensagem + resposta) a janela viu terminar nesta conversa. */
  readonly trocas: number;
  readonly criadaEm: number;
  /** Chat fechado não é vigiado: o estado fica o último visto. */
  readonly chatAberto: boolean;
  /** A última vez que a janela olhou o chat; null se nunca olhou. */
  readonly vistaEm: number | null;
}

/** Tarefa = endereço do chat + boletim + estado. O boletim fica no histórico da tarefa. */
export interface Tarefa extends ParteDaJanela {
  readonly id: TarefaId;
}

/**
 * Parte do boletim que a IA da própria tarefa escreve quando a janela pede (ADR 0006). É dado, não ordem.
 * Na tela: "A IA escreveu".
 */
export interface ParteDaIa {
  /** O pedido atual, como a IA entendeu (inclui o que o Vitin mandou direto no chat). */
  readonly pedido: string;
  /** O que ela entregou até agora. */
  readonly entregue: string;
  /** O que falta, ou "concluído". É a opinião dela: pronta só o Vitin marca. */
  readonly falta: string;
}

/** Um boletim do histórico da tarefa. As duas partes ficam separadas e nunca se misturam. */
export interface Boletim {
  readonly tarefa: TarefaId;
  /** 1, 2, 3... na ordem em que foram feitos. */
  readonly numero: number;
  /** Em qual troca foi feito. Se a tarefa já passou dela, o boletim está desatualizado. */
  readonly feitoNaTroca: number;
  readonly feitoEm: number;
  /** O que a janela via quando o boletim foi feito. */
  readonly janela: ParteDaJanela;
  readonly ia: ParteDaIa;
}

// ---------- v2: coordenador ----------

/**
 * A parte do boletim do coordenador que o coordenador que sai escreve, na hora de passar o crachá. É dado, não
 * ordem. Proposta da thread G (17/12), falta o Vitin confirmar.
 */
export interface ParteDoCoordenador {
  /** O plano daqui pra frente. */
  readonly plano: string;
  /** O que vem primeiro. */
  readonly prioridades: string;
  /** As perguntas que ainda não têm resposta. */
  readonly perguntas: string;
}

/** Um boletim do coordenador. O histórico só acrescenta. O objetivo não vai aqui: é do Vitin e fica à parte. */
export interface BoletimDoCoordenador {
  /** 1, 2, 3... na ordem em que foram feitos. */
  readonly numero: number;
  readonly feitoEm: number;
  /** O nome do chat que escreveu ("Claude 1"). */
  readonly por: string;
  readonly coordenador: ParteDoCoordenador;
  /** A última decisão do registro que já existia quando ele escreveu. */
  readonly registroAte: number;
}
