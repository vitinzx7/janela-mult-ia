// Contrato entre as páginas locais (a mesa, as molduras dos chats e o painel) e o processo principal.
// Sem electron: tudo aqui é puro e testado.
import { podePedirBoletim } from '../nucleo/boletim';
import { LIMITE_DO_OBJETIVO, tituloDaTarefa } from '../nucleo/coordenacao';
import type { Decisao } from '../nucleo/registro';
import { boletimDesatualizado } from '../nucleo/tarefas';
import type {
  Boletim,
  EstadoLinha,
  IaId,
  Modo,
  ModoDoGrupo,
  ParteDaIa,
  ParteDoCoordenador,
  Tarefa,
  TarefaId,
  TipoEnvio,
} from '../nucleo/tipos';
import { IAS } from '../nucleo/tipos';
import type { ChatId, Lados, Retangulo } from './mesa';
import type { Lado } from './plugues';
import type { Luz } from './semaforo';
import type { ResultadoDoPasso } from './teste-adaptadores';

// Os mesmos nomes estão escritos à mão nos preloads (o preload sandboxed não importa arquivo
// local); um teste confere que os dois lados batem.
export const CANAL_PEDIR_ESTADO = 'janela:pedir-estado';
export const CANAL_COMANDO = 'janela:comando';
export const CANAL_ESTADO = 'janela:estado';
export const CANAL_MOLDURA_PEDIR_ESTADO = 'moldura:pedir-estado';
export const CANAL_MOLDURA_COMANDO = 'moldura:comando';
export const CANAL_MOLDURA_ESTADO = 'moldura:estado';
export const CANAL_PAINEL_PEDIR_ESTADO = 'painel:pedir-estado';
export const CANAL_PAINEL_COMANDO = 'painel:comando';
export const CANAL_PAINEL_ESTADO = 'painel:estado';
/** Os comandos da aba Tarefas (v2) vão por um canal só deles: não mexem no `ComandoDoPainel` da v1. */
export const CANAL_PAINEL_TAREFAS = 'painel:tarefas';

// ---------- a mesa (fundo da janela, com a barra de ferramentas e as linhas) ----------

/**
 * O painel da direita tem três abas: a Aprovação (o que espera o OK do Vitin), as Tarefas (v2) e a Config (o
 * resto).
 */
export type AbaDoPainel = 'aprovacao' | 'tarefas' | 'config';
const ehAba = (x: unknown): x is AbaDoPainel => x === 'aprovacao' || x === 'tarefas' || x === 'config';

/** O maior texto que a caixa de comparar manda de uma vez. */
export const LIMITE_DO_COMPARAR = 20_000;

export type ComandoDaMesa =
  | { readonly tipo: 'adicionar-chat'; readonly ia: IaId }
  | { readonly tipo: 'mostrar-chat'; readonly id: ChatId }
  /** Abre o painel nessa aba; se ele já está aberto nela, fecha. */
  | { readonly tipo: 'abrir-painel'; readonly aba: AbaDoPainel }
  /** A caixa de comparar: o que o Vitin escreveu vai pra todos os chats ligados (digitar e enviar já é o OK). */
  | { readonly tipo: 'comparar-enviar'; readonly texto: string }
  | { readonly tipo: 'modo-da-janela'; readonly modo: Modo };

/** A caixa de comparar, embaixo da janela, enquanto o modo comparar está ligado. */
export interface CompararNaTela {
  readonly ligado: boolean;
  /** Os nomes de quem recebe (quem tem linha ativa, fora a memória única). */
  readonly destinos: readonly string[];
  readonly enviando: boolean;
  /** Quantos envios deram certo: quando muda, a caixa se esvazia. */
  readonly enviados: number;
  /** Altura da caixa: os chats ficam acima dela. */
  readonly altura: number;
}

export interface ChatNaBarra {
  readonly id: ChatId;
  readonly ia: IaId;
  readonly rotulo: string;
  readonly visivel: boolean;
  readonly frente: boolean;
  readonly mestre: boolean;
  /** Onde o chat está na janela: as linhas são desenhadas entre os quadros. */
  readonly quadro: Retangulo;
  readonly luz: Luz;
  /** A cor do grupo dele (null: sem grupo). */
  readonly cor: string | null;
}

export interface PontaNaTela {
  readonly lado: Lado;
  readonly x: number;
  readonly y: number;
}

export interface LinhaNaTela {
  readonly a: ChatId;
  readonly b: ChatId;
  readonly estado: EstadoLinha;
  /** A cor do grupo: o cabo e os plugues usam ela. */
  readonly cor: string;
  /** Onde o cabo encosta em cada chat; null se um dos dois está escondido. */
  readonly pontas: { readonly a: PontaNaTela; readonly b: PontaNaTela } | null;
}

export interface EstadoDaMesa {
  /** Altura da barra de ferramentas: os chats nunca sobem acima dela. */
  readonly alturaBarra: number;
  readonly ias: readonly { readonly ia: IaId; readonly nome: string }[];
  readonly chats: readonly ChatNaBarra[];
  readonly linhas: readonly LinhaNaTela[];
  readonly pendentes: number;
  readonly painelAberto: boolean;
  /** Em que aba o painel está (vale quando aberto). */
  readonly aba: AbaDoPainel;
  /** Última mensagem pro Vitin (ex.: por que um envio não saiu), ou null. */
  readonly aviso: string | null;
  readonly comparar: CompararNaTela;
}

// ---------- a moldura de cada chat (barra de título e bordas) ----------

export type ComandoDaMoldura =
  | { readonly tipo: 'gesto-inicio' }
  | { readonly tipo: 'gesto'; readonly lados: Lados; readonly dx: number; readonly dy: number }
  | { readonly tipo: 'gesto-fim' }
  | { readonly tipo: 'esconder' }
  /** Maximiza (ocupa a mesa toda) ou restaura. */
  | { readonly tipo: 'maximizar' }
  | { readonly tipo: 'fechar' }
  /** Começa uma linha saindo deste chat. */
  | { readonly tipo: 'ligar' }
  /** Termina a linha começada em outro chat, chegando neste. */
  | { readonly tipo: 'ligar-aqui' }
  | { readonly tipo: 'cancelar-ligar' }
  /** Dá a este chat o crachá do grupo dele. */
  | { readonly tipo: 'cracha' }
  /** Modo agente: pede ao mestre o contexto de entrada pra este chat. */
  | { readonly tipo: 'passar-contexto' }
  /** Troca o modo do grupo deste chat (a chave agente | memória na barra de título). */
  | { readonly tipo: 'modo-do-grupo'; readonly modo: ModoDoGrupo }
  /** Memória única, da memória pro chat: anexa neste chat tudo o que o grupo guardou (sem enviar). */
  | { readonly tipo: 'receber-memoria' }
  /** Chat completo: lê a conversa inteira e copia (em memória única, também guarda na memória do grupo). */
  | { readonly tipo: 'chat-completo' }
  /** Copia de novo o último chat completo lido, sem ler outra vez. */
  | { readonly tipo: 'copiar-de-novo' };

/**
 * Como a moldura aparece durante uma ligação: nenhuma em andamento; este é de onde a linha sai; este
 * pode receber a linha; ou já está ligado a quem começou.
 */
export type PapelNaLigacao = 'nenhum' | 'origem' | 'pode-receber' | 'ja-ligado';

export interface EstadoDaMoldura {
  readonly rotulo: string;
  readonly ia: IaId;
  readonly frente: boolean;
  readonly mestre: boolean;
  /** Tem pelo menos uma linha (só quem tem linha pode receber o crachá). */
  readonly ligado: boolean;
  /** Está num grupo em memória única (lá não tem crachá). */
  readonly memoria: boolean;
  /** Ocupa a mesa toda. */
  readonly maximizado: boolean;
  /** Modo agente: o mestre pode passar contexto pra este chat. */
  readonly podePassarContexto: boolean;
  /** Já leu o chat completo dele (o ⋯ mostra "copiar de novo"). */
  readonly temChatCompleto: boolean;
  /** O grupo dele: a cor (o contorno), o nome da cor e o modo (a chave agente | memória na barra de título). */
  readonly grupo: { readonly cor: string; readonly nome: string; readonly modo: ModoDoGrupo } | null;
  /** Onde desenhar os plugues das linhas dele, na própria borda (pos: ao longo da beira, a partir do canto). */
  readonly plugues: readonly {
    readonly lado: Lado;
    readonly pos: number;
    readonly cor: string;
    readonly pausada: boolean;
  }[];
  readonly ligacao: PapelNaLigacao;
  readonly luz: Luz;
  /** A moldura desenha a barra e as bordas com estas medidas (as mesmas da mesa). */
  readonly alturaTitulo: number;
  readonly borda: number;
}

// ---------- o painel (a config: aprovação, chats, grupos e linhas, avançado) ----------

/** O que dá pra fazer num chat pelo Config (as mesmas ações da barra de título e do ⋯). */
export type AcaoDoChat =
  | 'mostrar'
  | 'esconder'
  | 'maximizar'
  | 'fechar'
  | 'cracha'
  | 'passar-contexto'
  | 'chat-completo'
  | 'copiar-de-novo'
  | 'receber-memoria';
export const ACOES_DO_CHAT: readonly AcaoDoChat[] = [
  'mostrar',
  'esconder',
  'maximizar',
  'fechar',
  'cracha',
  'passar-contexto',
  'chat-completo',
  'copiar-de-novo',
  'receber-memoria',
];

export interface ChatNoPainel {
  readonly id: ChatId;
  readonly ia: IaId;
  readonly rotulo: string;
  /** A cor do grupo dele (null: sem grupo). */
  readonly cor: string | null;
  readonly luz: Luz;
  readonly visivel: boolean;
  readonly maximizado: boolean;
  readonly frente: boolean;
  readonly mestre: boolean;
  /** Está num grupo em memória única. */
  readonly memoria: boolean;
  /** Pode receber o crachá: tem linha, não é mestre e o grupo não está em memória única. */
  readonly podeCracha: boolean;
  /** Modo agente: está ligado direto ao mestre por linha ativa, então o mestre pode passar contexto pra ele. */
  readonly podePassarContexto: boolean;
  /** Já leu o chat completo dele (dá pra copiar de novo sem ler outra vez). */
  readonly temChatCompleto: boolean;
  /** Está lendo o chat completo agora (a página está rolando). */
  readonly lendoChatCompleto: boolean;
  /** O seletor de modelo do site, como foi lido da última vez (null: ainda não leu). */
  readonly modelo: { readonly botao: string; readonly atual: string | null; readonly opcoes: readonly string[] } | null;
  /** A janela está mexendo no seletor de modelo agora. */
  readonly mexendoNoModelo: boolean;
  /** Os outros chats abertos que ainda não estão ligados direto a este. */
  readonly podeLigarCom: readonly { readonly id: ChatId; readonly rotulo: string }[];
}

export interface EnvioNaTela {
  readonly id: string;
  readonly tipo: TipoEnvio;
  readonly destino: string;
  readonly origem: string | null;
  readonly sobre: string | null;
  /** Exatamente o que vai ser colado no chat de destino. */
  readonly texto: string;
  readonly tokens: number;
}

export interface LinhaNoPainel extends LinhaNaTela {
  readonly nomeA: string;
  readonly nomeB: string;
}

export interface EstadoDoPainel {
  readonly aba: AbaDoPainel;
  /** As IAs que dá pra abrir (pro "Abrir chat"). */
  readonly ias: readonly { readonly ia: IaId; readonly nome: string }[];
  readonly chats: readonly ChatNoPainel[];
  readonly pendentes: readonly EnvioNaTela[];
  readonly linhas: readonly LinhaNoPainel[];
  readonly grupos: readonly {
    readonly chats: readonly string[];
    readonly mestre: string | null;
    readonly modo: ModoDoGrupo;
    /** A cor do grupo (o contorno dos chats dele) e o nome dela ("violeta"). */
    readonly cor: string;
    readonly nomeDaCor: string;
    /** Um chat do grupo: é por ele que o painel pede pra mudar o modo do grupo. */
    readonly chat: ChatId;
    /** Na memória única: quantas trocas estão guardadas e o texto, pra conferir. null no modo agente. */
    readonly memoria: { readonly trocas: number; readonly texto: string } | null;
  }[];
  readonly aviso: string | null;
  /**
   * A aba Tarefas (v2). Opcional até a G ligar o núcleo de tarefas no main.ts: sem ele, a aba diz que ainda não
   * está ligada em vez de mostrar uma lista vazia que não funciona.
   */
  readonly tarefas?: TarefasNaTela;
  /** Delegar (o principal) ou comparar (a caixa embaixo da janela manda pra todos os ligados). */
  readonly modoDaJanela: Modo;
  /** Os nomes de quem recebe o comparar agora. */
  readonly destinosDoComparar: readonly string[];
  /** Um teste está rodando (os botões de teste ficam desligados). */
  readonly testando: boolean;
  /** Tem chat aberto pra testar. */
  readonly podeTestar: boolean;
  /** O último resultado dos testes de cada chat: os passos do teste dos adaptadores e o jeito do anexo. */
  readonly testes: readonly {
    readonly rotulo: string;
    readonly passos: readonly ResultadoDoPasso[];
    readonly anexo: string | null;
    /** O que a medição do seletor de modelo achou (ex.: "7 opções"), ou null se não mediu. */
    readonly modelos: string | null;
  }[];
}

export type ComandoDoPainel =
  | { readonly tipo: 'aprovar'; readonly id: string }
  | { readonly tipo: 'recusar'; readonly id: string }
  | { readonly tipo: 'pausar-linha'; readonly a: ChatId; readonly b: ChatId }
  | { readonly tipo: 'retomar-linha'; readonly a: ChatId; readonly b: ChatId }
  | { readonly tipo: 'desligar'; readonly a: ChatId; readonly b: ChatId }
  | { readonly tipo: 'modo-do-grupo'; readonly chat: ChatId; readonly modo: ModoDoGrupo }
  /** Apaga a memória do grupo do chat (pra começar outro contexto). */
  | { readonly tipo: 'limpar-memoria'; readonly chat: ChatId }
  /** Copia o texto da memória do grupo do chat. */
  | { readonly tipo: 'copiar-memoria'; readonly chat: ChatId }
  | { readonly tipo: 'adicionar-chat'; readonly ia: IaId }
  /** Uma ação num chat: as mesmas da barra de título e do ⋯. */
  | { readonly tipo: 'chat'; readonly id: ChatId; readonly acao: AcaoDoChat }
  /** Liga dois chats por uma linha (de onde a linha sai importa: ver Estado.ligar). */
  | { readonly tipo: 'ligar'; readonly de: ChatId; readonly para: ChatId }
  /** Lê as opções do seletor de modelo do chat (abre e fecha o seletor; não envia nada). */
  | { readonly tipo: 'ler-modelos'; readonly id: ChatId }
  /** Escolhe o modelo do chat pelo nome que o seletor mostra. */
  | { readonly tipo: 'escolher-modelo'; readonly id: ChatId; readonly nome: string }
  | { readonly tipo: 'modo-da-janela'; readonly modo: Modo }
  /** Troca de aba dentro do painel. */
  | { readonly tipo: 'aba'; readonly aba: AbaDoPainel }
  | { readonly tipo: 'testar-adaptadores' }
  | { readonly tipo: 'testar-anexo' }
  /** Lê agora a última resposta do coordenador e atualiza a Aprovação. */
  | { readonly tipo: 'ler-coordenador' }
  /** Medição: abre e fecha o seletor de modelo de cada chat e registra as opções (não envia nada). */
  | { readonly tipo: 'medir-modelos' }
  /** Apaga a arrumação salva: a próxima abertura volta pra de partida. */
  | { readonly tipo: 'esquecer-arrumacao' }
  | { readonly tipo: 'fechar-painel' };

// ---------- a aba Tarefas (v2) ----------

export type CampoDaIa = keyof ParteDaIa;
export const CAMPOS_DA_IA: readonly CampoDaIa[] = ['pedido', 'entregue', 'falta'];

/**
 * Algo que a janela viu de errado numa tarefa e que o Vitin precisa saber. O estado da tarefa não muda por
 * causa disto (fica o último visto).
 * - adaptador: a janela não achou um elemento do site (ele mudou de layout); `detalhe` diz qual.
 * - login: o login da IA caiu.
 * - boletim-ausente: a IA respondeu ao pedido de boletim, mas sem o bloco com a marca.
 */
export interface AvisoDaTarefa {
  readonly tipo: 'adaptador' | 'login' | 'boletim-ausente';
  readonly detalhe: string | null;
}

/** Um boletim do histórico, só com o que a tela mostra. A parte da janela de cada um não vai: a tela mostra a de agora. */
export interface BoletimNaTela {
  readonly numero: number;
  readonly feitoNaTroca: number;
  readonly feitoEm: number;
  /** Texto de IA: a tela só mostra como texto puro, nunca como HTML. */
  readonly ia: ParteDaIa;
  /** Campos que passaram do limite e foram cortados (quem corta é a thread E; vazio enquanto ela não avisa). */
  readonly cortados: readonly CampoDaIa[];
}

export interface TarefaNaTela extends Tarefa {
  /** A primeira linha do pedido inicial (a tarefa não tem título próprio). */
  readonly titulo: string;
  /** 1 = a próxima a abrir; null se não está esperando vaga (na fila e null = a janela já está abrindo o chat). */
  readonly posicaoNaFila: number | null;
  /** Do primeiro ao último. Só acrescenta. */
  readonly boletins: readonly BoletimNaTela[];
  /** O último boletim foi feito numa troca que a tarefa já passou; null se atual ou se não há boletim. */
  readonly desatualizado: { readonly feitoNaTroca: number; readonly trocas: number } | null;
  /**
   * O botão "pedir boletim agora" vale: a regra de nucleo/boletim.ts (só com a IA aguardando você e o chat
   * aberto) e nenhum outro pedido de boletim desta tarefa em andamento.
   */
  readonly podePedirBoletim: boolean;
  /** Tem um pedido de boletim na Aprovação ou esperando a IA responder. */
  readonly boletimPedido: boolean;
  /** O Vitin mandou fechar o chat enquanto a IA gerava: fecha sozinho quando ela parar. */
  readonly fechaQuandoParar: boolean;
  /** A IA escreveu "concluído" no último boletim, mas a janela vê a tarefa gerando: vale a janela. */
  readonly discorda: boolean;
  readonly avisos: readonly AvisoDaTarefa[];
}

/** O que a criação de tarefa oferece pra cada IA. Lista vazia = ainda não medida: a tela pede pra digitar. */
export interface OpcoesDaIa {
  readonly ia: IaId;
  readonly nome: string;
  readonly modelos: readonly string[];
  readonly forcas: readonly string[];
}

/** Uma decisão do registro, como a tela mostra. */
export interface DecisaoNaTela {
  readonly numero: number;
  readonly em: number;
  readonly decisao: Decisao;
  readonly oQue: string;
}

/** O coordenador (decidido pelo Vitin em 17/12: fora das linhas, crachá próprio, pede tarefa por bloco). */
export interface CoordenadorNaTela {
  /** Quem está com o crachá de coordenador; null se ninguém. */
  readonly chat: { readonly id: ChatId; readonly rotulo: string; readonly ia: IaId } | null;
  /** Escrito pelo Vitin. */
  readonly objetivo: string;
  readonly limiteDoObjetivo: number;
  /** O tamanho máximo de cada campo do boletim do coordenador: a tela mostra "74/400". */
  readonly limiteDoCampo: number;
  /** O último boletim do coordenador (texto de IA: a tela só mostra como texto puro). */
  readonly ultimoBoletim: {
    readonly numero: number;
    readonly feitoEm: number;
    readonly por: string;
    readonly coordenador: ParteDoCoordenador;
  } | null;
  /** A troca de crachá em andamento, com os nomes dos chats. */
  readonly troca: {
    readonly de: string | null;
    readonly para: string;
    readonly fase: 'boletim' | 'esperando-boletim' | 'pacote';
  } | null;
  /** Tem coisa nova que o coordenador ainda não recebeu (o botão "atualizar" vale). */
  readonly temNovidade: boolean;
  /** Os chats abertos que podem receber o crachá: sem linha e que não são de tarefa. */
  readonly candidatos: readonly { readonly id: ChatId; readonly rotulo: string }[];
  /** As últimas decisões do registro, da mais nova pra mais antiga. */
  readonly registro: readonly DecisaoNaTela[];
  /** Quantas decisões o registro tem no total. */
  readonly decisoes: number;
}

export interface TarefasNaTela {
  /** A hora em que o estado foi montado: a tela conta "há 6 min" a partir daqui. */
  readonly agora: number;
  /** Quantas tarefas rodam ao mesmo tempo (a fila de tarefas; decidido pelo Vitin: 2). */
  readonly limite: number | null;
  /** O tamanho máximo de cada campo da parte da IA (`LIMITE_POR_CAMPO`, em nucleo/tarefas.ts): a tela mostra "171/500". */
  readonly limiteDoCampo: number;
  readonly opcoes: readonly OpcoesDaIa[];
  /** Na ordem em que foram criadas. */
  readonly tarefas: readonly TarefaNaTela[];
  /** Não deu pra ler a lista: a tela mostra o erro com "tentar de novo". null = tudo bem. */
  readonly erro: string | null;
  /** O coordenador; opcional pra tela funcionar mesmo sem ele. */
  readonly coordenador?: CoordenadorNaTela;
}

export type ComandoDeTarefas =
  /** Cria a tarefa: chat novo na IA, com modelo, força e o pedido. O que o Vitin digita sai direto (é o OK dele). */
  | {
      readonly tipo: 'criar';
      readonly ia: IaId;
      readonly modelo: string;
      readonly forca: string;
      readonly pedido: string;
    }
  /** Abre (ou traz pra frente) o chat da tarefa na conversa dela. */
  | { readonly tipo: 'abrir-chat'; readonly id: TarefaId }
  | { readonly tipo: 'fechar-chat'; readonly id: TarefaId }
  /** Só o Vitin marca. */
  | { readonly tipo: 'marcar-pronta'; readonly id: TarefaId }
  /** A janela escreve o pedido de boletim; ele cai na Aprovação, não sai sozinho. */
  | { readonly tipo: 'pedir-boletim'; readonly id: TarefaId }
  /** O objetivo do coordenador, escrito pelo Vitin. */
  | { readonly tipo: 'definir-objetivo'; readonly texto: string }
  /** Passa o crachá de coordenador pra esse chat (tudo pela Aprovação). */
  | { readonly tipo: 'passar-cracha'; readonly chat: ChatId }
  /** Manda pro coordenador só o que mudou (pela Aprovação). */
  | { readonly tipo: 'atualizar-coordenador' };

/** O maior pedido que a criação de tarefa aceita (a mesma medida do comparar). */
export const LIMITE_DO_PEDIDO = 20_000;
/** Modelo e força são o nome que o site mostra: curtos. */
const LIMITE_DO_NOME = 100;

/** Primeira linha com texto do pedido, em uma linha só e sem passar de 80 caracteres (o mesmo do núcleo). */
export { tituloDaTarefa };

/** A IA disse que acabou ("Concluído", "concluída. Nada pendente...")? É só a opinião dela. */
export function iaDizConcluido(falta: string): boolean {
  return /^\s*conclu[ií]d[oa]\b/i.test(falta);
}

export interface ExtrasDaTarefa {
  readonly posicaoNaFila?: number | null;
  readonly boletimPedido?: boolean;
  readonly fechaQuandoParar?: boolean;
  readonly avisos?: readonly AvisoDaTarefa[];
  /** Os campos cortados de cada boletim, pelo número dele. */
  readonly cortados?: Readonly<Record<number, readonly CampoDaIa[]>>;
}

/**
 * Monta o que a tela vê de uma tarefa, a partir do que o núcleo guarda. Pura: quem liga o núcleo à tela
 * (main.ts) só chama isto. Quando a IA diz "concluído" e a janela vê gerando, `discorda` é true (vale a janela).
 */
export function tarefaNaTela(tarefa: Tarefa, boletins: readonly Boletim[], extras: ExtrasDaTarefa = {}): TarefaNaTela {
  const ultimo = boletins.at(-1);
  const gerando = tarefa.estado === 'rodando' || tarefa.estado === 'travou';
  return {
    ...tarefa,
    titulo: tituloDaTarefa(tarefa.pedidoInicial),
    posicaoNaFila: tarefa.estado === 'na-fila' ? (extras.posicaoNaFila ?? null) : null,
    boletins: boletins.map((b) => ({
      numero: b.numero,
      feitoNaTroca: b.feitoNaTroca,
      feitoEm: b.feitoEm,
      ia: { pedido: b.ia.pedido, entregue: b.ia.entregue, falta: b.ia.falta },
      cortados: extras.cortados?.[b.numero] ?? [],
    })),
    desatualizado:
      ultimo !== undefined && boletimDesatualizado(ultimo, tarefa)
        ? { feitoNaTroca: ultimo.feitoNaTroca, trocas: tarefa.trocas }
        : null,
    podePedirBoletim: podePedirBoletim(tarefa).ok && !(extras.boletimPedido ?? false),
    boletimPedido: extras.boletimPedido ?? false,
    fechaQuandoParar: extras.fechaQuandoParar ?? false,
    discorda: ultimo !== undefined && gerando && iaDizConcluido(ultimo.ia.falta),
    avisos: extras.avisos ?? [],
  };
}

// ---------- validação: as páginas são "de fora" do ponto de vista de confiança ----------

const ehIa = (x: unknown): x is IaId => typeof x === 'string' && (IAS as readonly string[]).includes(x);
const ehModo = (x: unknown): x is Modo => x === 'delegar' || x === 'comparar';

/** claude-1, chatgpt-12...: a IA e um número de 1 a 999. */
export function ehChatId(x: unknown): x is ChatId {
  if (typeof x !== 'string') return false;
  const m = /^([a-z]+)-([1-9]\d{0,2})$/.exec(x);
  return m !== null && ehIa(m[1]);
}

/** Id de envio da fila (um UUID): só letras, números e hífen. */
const ehIdDeEnvio = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);

const objeto = (x: unknown): Record<string, unknown> | null =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

/** O deslocamento do gesto: número de verdade e de tamanho razoável (nada de NaN ou Infinity). */
const LIMITE_DESLOCAMENTO = 100_000;
const deslocamento = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= LIMITE_DESLOCAMENTO;

function lados(x: unknown): Lados | null {
  const o = objeto(x);
  if (o === null) return null;
  const { cima, baixo, esquerda, direita } = o;
  if (
    typeof cima !== 'boolean' ||
    typeof baixo !== 'boolean' ||
    typeof esquerda !== 'boolean' ||
    typeof direita !== 'boolean'
  ) {
    return null;
  }
  return { cima, baixo, esquerda, direita };
}

export function validarComandoDaMesa(x: unknown): ComandoDaMesa | null {
  const o = objeto(x);
  if (o === null) return null;
  if (o['tipo'] === 'abrir-painel') return ehAba(o['aba']) ? { tipo: 'abrir-painel', aba: o['aba'] } : null;
  if (o['tipo'] === 'modo-da-janela') return ehModo(o['modo']) ? { tipo: 'modo-da-janela', modo: o['modo'] } : null;
  if (o['tipo'] === 'comparar-enviar') {
    const t = o['texto'];
    return typeof t === 'string' && t.trim() !== '' && t.length <= LIMITE_DO_COMPARAR
      ? { tipo: 'comparar-enviar', texto: t }
      : null;
  }
  if (o['tipo'] === 'adicionar-chat' && ehIa(o['ia'])) return { tipo: 'adicionar-chat', ia: o['ia'] };
  if (o['tipo'] === 'mostrar-chat' && ehChatId(o['id'])) return { tipo: 'mostrar-chat', id: o['id'] };
  return null;
}

export function validarComandoDaMoldura(x: unknown): ComandoDaMoldura | null {
  const o = objeto(x);
  if (o === null) return null;
  switch (o['tipo']) {
    case 'gesto-inicio':
    case 'gesto-fim':
    case 'esconder':
    case 'maximizar':
    case 'fechar':
    case 'ligar':
    case 'ligar-aqui':
    case 'cancelar-ligar':
    case 'cracha':
    case 'passar-contexto':
    case 'receber-memoria':
    case 'chat-completo':
    case 'copiar-de-novo':
      return { tipo: o['tipo'] };
    case 'modo-do-grupo': {
      const modo = o['modo'];
      return modo === 'agente' || modo === 'memoria-unica' ? { tipo: 'modo-do-grupo', modo } : null;
    }
    case 'gesto': {
      const l = lados(o['lados']);
      const { dx, dy } = o;
      if (l === null || !deslocamento(dx) || !deslocamento(dy)) return null;
      return { tipo: 'gesto', lados: l, dx, dy };
    }
    default:
      return null;
  }
}

export function validarComandoDoPainel(x: unknown): ComandoDoPainel | null {
  const o = objeto(x);
  if (o === null) return null;
  switch (o['tipo']) {
    case 'fechar-painel':
    case 'testar-adaptadores':
    case 'testar-anexo':
    case 'ler-coordenador':
    case 'medir-modelos':
    case 'esquecer-arrumacao':
      return { tipo: o['tipo'] };
    case 'aprovar':
    case 'recusar':
      return ehIdDeEnvio(o['id']) ? { tipo: o['tipo'], id: o['id'] } : null;
    case 'pausar-linha':
    case 'retomar-linha':
    case 'desligar': {
      const { a, b } = o;
      return ehChatId(a) && ehChatId(b) && a !== b ? { tipo: o['tipo'], a, b } : null;
    }
    case 'modo-do-grupo': {
      const { chat, modo } = o;
      return ehChatId(chat) && (modo === 'agente' || modo === 'memoria-unica')
        ? { tipo: 'modo-do-grupo', chat, modo }
        : null;
    }
    case 'limpar-memoria':
    case 'copiar-memoria':
      return ehChatId(o['chat']) ? { tipo: o['tipo'], chat: o['chat'] } : null;
    case 'adicionar-chat':
      return ehIa(o['ia']) ? { tipo: 'adicionar-chat', ia: o['ia'] } : null;
    case 'chat': {
      const { id, acao } = o;
      return ehChatId(id) && typeof acao === 'string' && (ACOES_DO_CHAT as readonly string[]).includes(acao)
        ? { tipo: 'chat', id, acao: acao as AcaoDoChat }
        : null;
    }
    case 'ligar': {
      const { de, para } = o;
      return ehChatId(de) && ehChatId(para) && de !== para ? { tipo: 'ligar', de, para } : null;
    }
    case 'ler-modelos':
      return ehChatId(o['id']) ? { tipo: 'ler-modelos', id: o['id'] } : null;
    case 'escolher-modelo': {
      const { id, nome } = o;
      return ehChatId(id) && typeof nome === 'string' && nome.trim() !== '' && nome.length <= 100
        ? { tipo: 'escolher-modelo', id, nome }
        : null;
    }
    case 'modo-da-janela':
      return ehModo(o['modo']) ? { tipo: 'modo-da-janela', modo: o['modo'] } : null;
    case 'aba':
      return ehAba(o['aba']) ? { tipo: 'aba', aba: o['aba'] } : null;
    default:
      return null;
  }
}

const ehIdDeTarefa = (x: unknown): x is TarefaId => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);

/** Nome de modelo ou de força: texto curto de verdade, sem sobra de espaço. */
function nomeCurto(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const n = x.trim();
  return n !== '' && n.length <= LIMITE_DO_NOME ? n : null;
}

/** Os comandos da aba Tarefas. A página é "de fora": só passa o que tem o formato certo. */
export function validarComandoDeTarefas(x: unknown): ComandoDeTarefas | null {
  const o = objeto(x);
  if (o === null) return null;
  switch (o['tipo']) {
    case 'criar': {
      const { ia, pedido } = o;
      const modelo = nomeCurto(o['modelo']);
      const forca = nomeCurto(o['forca']);
      if (!ehIa(ia) || modelo === null || forca === null) return null;
      if (typeof pedido !== 'string' || pedido.trim() === '' || pedido.length > LIMITE_DO_PEDIDO) return null;
      return { tipo: 'criar', ia, modelo, forca, pedido };
    }
    case 'abrir-chat':
    case 'fechar-chat':
    case 'marcar-pronta':
    case 'pedir-boletim':
      return ehIdDeTarefa(o['id']) ? { tipo: o['tipo'], id: o['id'] } : null;
    case 'definir-objetivo': {
      const t = o['texto'];
      return typeof t === 'string' && t.length <= LIMITE_DO_OBJETIVO ? { tipo: 'definir-objetivo', texto: t } : null;
    }
    case 'passar-cracha':
      return ehChatId(o['chat']) ? { tipo: 'passar-cracha', chat: o['chat'] } : null;
    case 'atualizar-coordenador':
      return { tipo: 'atualizar-coordenador' };
    default:
      return null;
  }
}

export interface InfoDoRemetente {
  readonly idDoRemetente: number;
  /** O webContents que tem o direito de mandar por esse canal (a mesa, o painel, ou a moldura daquele chat). */
  readonly idEsperado: number;
  /** URL do quadro que mandou a mensagem (event.senderFrame.url). */
  readonly urlDoQuadro: string;
  readonly urlEsperada: string;
  /** true só se o quadro é o principal do webContents (não um iframe). */
  readonly quadroPrincipal: boolean;
}

/** IPC só vale se vier do webContents esperado, do quadro principal, e ainda na página dele. */
export function remetenteValido(i: InfoDoRemetente): boolean {
  return i.idDoRemetente === i.idEsperado && i.quadroPrincipal && i.urlDoQuadro === i.urlEsperada;
}
