// Contrato compartilhado do núcleo. O núcleo não importa electron nem mexe em HTML:
// fala com cada site só pelas seis operações de Adaptador.

export type IaId = 'claude' | 'chatgpt' | 'gemini';
export const IAS: readonly IaId[] = ['claude', 'chatgpt', 'gemini'];

export type Modo = 'delegar' | 'comparar';

/** desplugado = chat normal; plugado = a janela repassa; pausado = mantém a conversa e não repassa. */
export type EstadoPlug = 'desplugado' | 'plugado' | 'pausado';

/** Resposta do checarSaude(); alimenta o semáforo da interface. */
export type Saude =
  | { readonly ok: true }
  | { readonly ok: false; readonly faltando: readonly string[] };

/** As operações que todo adaptador (um por site) oferece. Só o adaptador toca no HTML. */
export interface Adaptador {
  readonly ia: IaId;
  abrirConversaNova(): Promise<void>;
  escrever(texto: string): Promise<void>;
  enviar(): Promise<void>;
  /** Só a última resposta da IA, nunca a página inteira. null quando a conversa ainda não tem resposta. */
  lerUltimaResposta(): Promise<string | null>;
  estaGerando(): Promise<boolean>;
  checarSaude(): Promise<Saude>;
}

export type Resultado<T> =
  | { readonly ok: true; readonly valor: T }
  | { readonly ok: false; readonly erro: string };

// ---------- Estado: modo, crachá e plug ----------

export interface EstadoPainel {
  /** fechado = sem adaptador, sem RAM e fora da conexão. */
  readonly aberto: boolean;
  readonly plug: EstadoPlug;
}

export interface FotoDoEstado {
  readonly modo: Modo;
  /** Quem está com o crachá de principal (null = ninguém). */
  readonly cracha: IaId | null;
  readonly paineis: Readonly<Record<IaId, EstadoPainel>>;
}

/** O que uma mudança de estado pede pro orquestrador fazer. O estado só decide; quem executa é o fluxo. */
export type Efeito =
  | { readonly tipo: 'abrir-conversa-nova'; readonly ia: IaId }
  | {
      readonly tipo: 'pedir-contexto-de-entrada';
      readonly de: IaId;
      readonly para: IaId;
      readonly quanto: 'tudo' | 'necessario';
    }
  | { readonly tipo: 'instruir-principal'; readonly ia: IaId }
  /** Invalida toda marca emitida pra essa IA ou que aponta pra ela. */
  | { readonly tipo: 'revogar-marcas'; readonly envolvendo: IaId }
  /** Tira da fila todo envio que vem dessa IA ou vai pra ela. */
  | { readonly tipo: 'descartar-envios'; readonly envolvendo: IaId };

// ---------- Fila de aprovação ----------

export type TipoEnvio = 'instrucao' | 'pedir-contexto' | 'contexto' | 'pedido' | 'resultado';

/** Algo que a janela quer mandar por conta própria e que espera o OK do Vitin. */
export interface EnvioPendente {
  readonly id: string;
  readonly tipo: TipoEnvio;
  /** Painel onde o texto vai ser colado. */
  readonly destino: IaId;
  /** De quem veio o conteúdo; null quando o texto é só da janela. */
  readonly origem: IaId | null;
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
