// Memória única: o histórico das trocas (a mensagem do Vitin e a resposta) de cada chat, e o que cada
// chat já tem. Quem decide quem está ligado a quem é o Estado; aqui só se guarda, se conta e se decide
// quando uma troca terminou. Fica só na memória do programa: fechar a janela apaga.
import type { ChatId, MensagemDaConversa } from './tipos';

export interface Troca {
  readonly id: number;
  /** O chat onde a troca aconteceu. */
  readonly chat: ChatId;
  /** A mensagem do Vitin; null se o adaptador não conseguiu ler. */
  readonly pergunta: string | null;
  readonly resposta: string;
}

export class Memoria {
  private trocas: Troca[] = [];
  private proximo = 1;
  /** O que cada chat já tem na conversa: as trocas dele e as que chegaram anexadas e foram enviadas. */
  private readonly tem = new Map<ChatId, Set<number>>();
  /** Anexadas na caixa e ainda não enviadas. */
  private readonly naCaixa = new Map<ChatId, Set<number>>();
  /** Quantos arquivos da memória cada chat já recebeu (o histórico inteiro recomeça a conta). */
  private readonly partes = new Map<ChatId, number>();

  /**
   * Guarda uma troca nova do chat. O que estava anexado na caixa dele foi junto com essa mensagem e passa
   * a ser dele. (Se o Vitin tirou o anexo antes de enviar, a janela não sabe: conta como enviado.)
   */
  registrar(chat: ChatId, pergunta: string | null, resposta: string): Troca {
    const troca: Troca = Object.freeze({ id: this.proximo++, chat, pergunta, resposta });
    this.trocas.push(troca);
    const tem = this.conjunto(this.tem, chat);
    tem.add(troca.id);
    for (const id of this.naCaixa.get(chat) ?? []) tem.add(id);
    this.naCaixa.delete(chat);
    return troca;
  }

  /** As trocas feitas nos chats `de` que `chat` ainda não tem nem estão na caixa dele, em ordem. */
  faltam(chat: ChatId, de: readonly ChatId[]): Troca[] {
    const tem = this.tem.get(chat);
    const naCaixa = this.naCaixa.get(chat);
    return this.trocas.filter((t) => de.includes(t.chat) && !tem?.has(t.id) && !naCaixa?.has(t.id));
  }

  /**
   * Trocas de uma conversa que já existia no chat (lida da página): entram como trocas dele, antes de tudo o
   * que foi guardado depois. A que já está guardada (mesma pergunta e resposta) não entra de novo. Devolve
   * quantas entraram.
   */
  importar(chat: ChatId, trocas: readonly TrocaNova[]): number {
    const chaveDe = (t: { readonly pergunta: string | null; readonly resposta: string }): string =>
      JSON.stringify([t.pergunta, t.resposta]);
    const ja = new Set(this.trocas.filter((t) => t.chat === chat).map(chaveDe));
    const novas: Troca[] = [];
    for (const t of trocas) {
      const k = chaveDe(t);
      if (ja.has(k)) continue;
      ja.add(k);
      novas.push(Object.freeze({ id: this.proximo++, chat, pergunta: t.pergunta, resposta: t.resposta }));
    }
    this.trocas = [...novas, ...this.trocas];
    const tem = this.conjunto(this.tem, chat);
    for (const t of novas) tem.add(t.id);
    return novas.length;
  }

  /** Todas as trocas feitas nos chats `de`, em ordem (pro histórico inteiro). */
  todas(de: readonly ChatId[]): Troca[] {
    return this.trocas.filter((t) => de.includes(t.chat));
  }

  /** O número do próximo arquivo da memória pro chat (1 = o primeiro). */
  proximaParte(chat: ChatId): number {
    return (this.partes.get(chat) ?? 0) + 1;
  }

  /**
   * Essas trocas foram anexadas na caixa do chat (ainda sem enviar). O histórico inteiro vale como a
   * parte 1 de novo: o que vier depois continua a partir dele.
   */
  anexou(chat: ChatId, ids: readonly number[], inteiro = false): void {
    const naCaixa = this.conjunto(this.naCaixa, chat);
    for (const id of ids) naCaixa.add(id);
    this.partes.set(chat, inteiro ? 1 : this.proximaParte(chat));
  }

  /**
   * Começa do zero pra esses chats (o Vitin vai testar outro contexto): apagam as trocas feitas neles e o
   * que cada um tinha recebido. Devolve quantas trocas sumiram.
   */
  limpar(chats: readonly ChatId[]): number {
    const antes = this.trocas.length;
    this.trocas = this.trocas.filter((t) => !chats.includes(t.chat));
    for (const c of chats) {
      this.tem.delete(c);
      this.naCaixa.delete(c);
      this.partes.delete(c);
    }
    return antes - this.trocas.length;
  }

  /** O chat fechou: some o que ele tinha e as trocas feitas nele. */
  esquecer(chat: ChatId): void {
    this.tem.delete(chat);
    this.naCaixa.delete(chat);
    this.partes.delete(chat);
    this.trocas = this.trocas.filter((t) => t.chat !== chat);
  }

  /** Quantas trocas estão guardadas, de todos os chats. */
  get tamanho(): number {
    return this.trocas.length;
  }

  /** Quantas foram guardadas sem a mensagem do Vitin (o adaptador não conseguiu ler). */
  get semPergunta(): number {
    return this.trocas.filter((t) => t.pergunta === null).length;
  }

  private conjunto(mapa: Map<ChatId, Set<number>>, chat: ChatId): Set<number> {
    let c = mapa.get(chat);
    if (c === undefined) {
      c = new Set();
      mapa.set(chat, c);
    }
    return c;
  }
}

// ---------- quando uma troca terminou ----------

/** Quanto tempo a troca nova precisa ficar parada, sem gerar, pra contar como terminada. */
export const ESTABILIDADE_DA_TROCA_MS = 2000;

/** O que a janela leu de um chat numa olhada. */
export interface Leitura {
  readonly gerando: boolean;
  readonly pergunta: string | null;
  readonly resposta: string | null;
  /** O id da conversa aberta (do endereço); null numa conversa nova, sem endereço próprio ainda. */
  readonly conversa: string | null;
}

export interface TrocaNova {
  readonly pergunta: string | null;
  readonly resposta: string;
}

/**
 * Olha cada chat de tempos em tempos e diz quando uma troca nova terminou: a última mensagem do Vitin e a
 * última resposta mudaram e ficaram paradas, sem gerar, por ESTABILIDADE_DA_TROCA_MS. A primeira olhada
 * num chat só marca o que já estava lá (conversa de antes não entra). Conversa vazia não conta.
 *
 * Abrir outra conversa que já existia (o endereço troca de um id pra outro) muda a última troca na tela sem
 * a IA gerar nada: isso é navegação, e só marca o que está lá. Se a IA gerar depois, é troca de verdade.
 */
export class ObservadorDeTrocas {
  /** O par (pergunta, resposta) da última troca que já contou, por chat. '' = conversa sem resposta. */
  private readonly base = new Map<ChatId, string>();
  private readonly candidato = new Map<ChatId, { readonly par: string; readonly desde: number }>();
  /** A conversa que cada chat mostrava na última olhada. */
  private readonly conversa = new Map<ChatId, string | null>();
  /** Chats que trocaram de uma conversa pra outra que já existia e ainda não geraram nada desde então. */
  private readonly navegou = new Set<ChatId>();

  observar(chat: ChatId, leitura: Leitura, agora: number): TrocaNova | null {
    const antes = this.conversa.get(chat);
    this.conversa.set(chat, leitura.conversa);
    if (antes !== undefined && antes !== null && leitura.conversa !== null && antes !== leitura.conversa)
      this.navegou.add(chat);
    if (leitura.gerando) {
      // A IA está gerando: o que vier é troca de verdade, mesmo depois de trocar de conversa.
      this.navegou.delete(chat);
      this.candidato.delete(chat);
      return null;
    }
    const par = leitura.resposta === null ? '' : JSON.stringify([leitura.pergunta, leitura.resposta]);
    const base = this.base.get(chat);
    if (base === undefined) {
      this.base.set(chat, par);
      return null;
    }
    if (leitura.resposta === null || par === base) {
      this.candidato.delete(chat);
      return null;
    }
    const c = this.candidato.get(chat);
    if (c === undefined || c.par !== par) {
      this.candidato.set(chat, { par, desde: agora });
      return null;
    }
    if (agora - c.desde < ESTABILIDADE_DA_TROCA_MS) return null;
    this.base.set(chat, par);
    this.candidato.delete(chat);
    if (this.navegou.delete(chat)) return null; // abriu outra conversa: só marca o que está na tela
    return { pergunta: leitura.pergunta, resposta: leitura.resposta };
  }

  /** Para de olhar o chat (saiu da memória única ou fechou): a próxima olhada recomeça do zero. */
  esquecer(chat: ChatId): void {
    this.base.delete(chat);
    this.candidato.delete(chat);
    this.conversa.delete(chat);
    this.navegou.delete(chat);
  }
}

/**
 * Junta as mensagens de uma conversa lida da página em trocas: cada mensagem do Vitin abre uma troca, e as
 * respostas que vêm depois (pode ser mais de uma) fecham. Resposta sem pergunta antes vira troca sem
 * pergunta; pergunta sem resposta (a última, ainda gerando) não entra; mensagem vazia é pulada.
 */
export function emTrocas(mensagens: readonly MensagemDaConversa[]): TrocaNova[] {
  const trocas: TrocaNova[] = [];
  let pergunta: string | null = null;
  let respostas: string[] = [];
  const fechar = (): void => {
    if (respostas.length > 0) trocas.push({ pergunta, resposta: respostas.join('\n\n') });
    pergunta = null;
    respostas = [];
  };
  for (const m of mensagens) {
    const texto = m.texto.trim();
    if (texto === '') continue;
    if (m.autor === 'usuario') {
      fechar();
      pergunta = texto;
    } else respostas.push(texto);
  }
  fechar();
  return trocas;
}
