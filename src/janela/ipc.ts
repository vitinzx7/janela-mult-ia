// Contrato entre as páginas locais (a mesa e as molduras dos chats) e o processo principal.
// Sem electron: tudo aqui é puro e testado.
import type { IaId } from '../nucleo/tipos';
import { IAS } from '../nucleo/tipos';
import type { ChatId, Lados } from './mesa';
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

// ---------- a mesa (fundo da janela, com a barra de ferramentas) ----------

export type ComandoDaMesa =
  | { readonly tipo: 'adicionar-chat'; readonly ia: IaId }
  | { readonly tipo: 'mostrar-chat'; readonly id: ChatId }
  | { readonly tipo: 'testar-adaptadores' };

export interface ChatNaBarra {
  readonly id: ChatId;
  readonly ia: IaId;
  readonly rotulo: string;
  readonly visivel: boolean;
  readonly frente: boolean;
  readonly luz: Luz;
  readonly teste: readonly ResultadoDoPasso[];
}

export interface EstadoDaMesa {
  /** Altura da barra de ferramentas: os chats nunca sobem acima dela. */
  readonly alturaBarra: number;
  readonly ias: readonly { readonly ia: IaId; readonly nome: string }[];
  readonly chats: readonly ChatNaBarra[];
  readonly testando: boolean;
}

// ---------- a moldura de cada chat (barra de título e bordas) ----------

export type ComandoDaMoldura =
  | { readonly tipo: 'gesto-inicio' }
  | { readonly tipo: 'gesto'; readonly lados: Lados; readonly dx: number; readonly dy: number }
  | { readonly tipo: 'gesto-fim' }
  | { readonly tipo: 'esconder' }
  | { readonly tipo: 'fechar' };

export interface EstadoDaMoldura {
  readonly rotulo: string;
  readonly ia: IaId;
  readonly frente: boolean;
  readonly luz: Luz;
  /** A moldura desenha a barra e as bordas com estas medidas (as mesmas da mesa). */
  readonly alturaTitulo: number;
  readonly borda: number;
}

// ---------- validação: as páginas são "de fora" do ponto de vista de confiança ----------

const ehIa = (x: unknown): x is IaId => typeof x === 'string' && (IAS as readonly string[]).includes(x);

/** claude-1, chatgpt-12...: a IA e um número de 1 a 999. */
export function ehChatId(x: unknown): x is ChatId {
  if (typeof x !== 'string') return false;
  const m = /^([a-z]+)-([1-9]\d{0,2})$/.exec(x);
  return m !== null && ehIa(m[1]);
}

const objeto = (x: unknown): Record<string, unknown> | null =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

/** O deslocamento do gesto: número de verdade e de tamanho razoável (nada de NaN ou Infinity). */
const LIMITE_DESLOCAMENTO = 100_000;
const deslocamento = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= LIMITE_DESLOCAMENTO;

function lados(x: unknown): Lados | null {
  const o = objeto(x);
  if (o === null) return null;
  const { cima, baixo, esquerda, direita } = o;
  if (typeof cima !== 'boolean' || typeof baixo !== 'boolean' || typeof esquerda !== 'boolean' || typeof direita !== 'boolean') {
    return null;
  }
  return { cima, baixo, esquerda, direita };
}

export function validarComandoDaMesa(x: unknown): ComandoDaMesa | null {
  const o = objeto(x);
  if (o === null) return null;
  if (o['tipo'] === 'testar-adaptadores') return { tipo: 'testar-adaptadores' };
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
    case 'fechar':
      return { tipo: o['tipo'] };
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

export interface InfoDoRemetente {
  readonly idDoRemetente: number;
  /** O webContents que tem o direito de mandar por esse canal (a mesa, ou a moldura daquele chat). */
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
