// A arrumação que a janela lembra entre uma abertura e outra: os chats (IA, número, lugar, escondido,
// maximizado), as linhas e quais grupos estão em memória única. Sem electron: só ler e escrever o texto,
// testado. O arquivo fica na pasta de dados do app; arquivo estragado vale como "sem arrumação".
// Não guarda conversa nem memória (a memória única fica só na RAM) nem o crachá.
import type { EstadoLinha } from '../nucleo/tipos';
import { IAS } from '../nucleo/tipos';
import type { ChatArrumado, ChatId, Retangulo } from './mesa';

export const VERSAO_DA_ARRUMACAO = 1;
const MAXIMO_DE_CHATS = 30;
const MAXIMO_DE_PIXELS = 100_000;

export interface LinhaArrumada {
  readonly a: ChatId;
  readonly b: ChatId;
  readonly estado: EstadoLinha;
}

export interface Arrumacao {
  readonly versao: typeof VERSAO_DA_ARRUMACAO;
  /** Tamanho da janela (a posição o Wayland não deixa escolher). */
  readonly janela: { readonly width: number; readonly height: number; readonly maximizada: boolean } | null;
  /** Na ordem de empilhamento: o último fica na frente. */
  readonly chats: readonly ChatArrumado[];
  readonly linhas: readonly LinhaArrumada[];
  /** Um chat de cada grupo que estava em memória única. */
  readonly memoriaUnica: readonly ChatId[];
}

export function escreverArrumacao(a: Arrumacao): string {
  return `${JSON.stringify(a, null, 2)}\n`;
}

const objeto = (x: unknown): Record<string, unknown> | null =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

const pixels = (x: unknown, minimo: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= minimo && x <= MAXIMO_DE_PIXELS;

function retangulo(x: unknown): Retangulo | null {
  const o = objeto(x);
  if (o === null) return null;
  const { x: px, y, width, height } = o;
  if (!pixels(px, -MAXIMO_DE_PIXELS) || !pixels(y, -MAXIMO_DE_PIXELS) || !pixels(width, 1) || !pixels(height, 1))
    return null;
  return { x: px, y, width, height };
}

function chat(x: unknown): ChatArrumado | null {
  const o = objeto(x);
  if (o === null) return null;
  const { ia, numero, visivel, maximizado } = o;
  const quadro = retangulo(o['quadro']);
  if (typeof ia !== 'string' || !(IAS as readonly string[]).includes(ia)) return null;
  if (typeof numero !== 'number' || !Number.isInteger(numero) || numero < 1 || numero > 999) return null;
  if (quadro === null || typeof visivel !== 'boolean' || typeof maximizado !== 'boolean') return null;
  return { ia: ia as ChatArrumado['ia'], numero, quadro, visivel, maximizado };
}

/** Lê o texto do arquivo. Qualquer coisa fora do formato devolve null: a janela abre com a arrumação de partida. */
export function lerArrumacao(texto: string): Arrumacao | null {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return null;
  }
  const o = objeto(bruto);
  if (o === null || o['versao'] !== VERSAO_DA_ARRUMACAO) return null;

  const listaDeChats = o['chats'];
  if (!Array.isArray(listaDeChats) || listaDeChats.length > MAXIMO_DE_CHATS) return null;
  const chats: ChatArrumado[] = [];
  for (const c of listaDeChats) {
    const ok = chat(c);
    if (ok === null) return null;
    if (chats.some((outro) => outro.ia === ok.ia && outro.numero === ok.numero)) return null;
    chats.push(ok);
  }
  const ids = new Set(chats.map((c) => `${c.ia}-${c.numero}`));

  const listaDeLinhas = o['linhas'];
  if (!Array.isArray(listaDeLinhas)) return null;
  const linhas: LinhaArrumada[] = [];
  for (const l of listaDeLinhas) {
    const ol = objeto(l);
    if (ol === null) return null;
    const { a, b, estado } = ol;
    if (typeof a !== 'string' || typeof b !== 'string' || a === b || !ids.has(a) || !ids.has(b)) return null;
    if (estado !== 'ativa' && estado !== 'pausada') return null;
    linhas.push({ a, b, estado });
  }

  const listaDeMemoria = o['memoriaUnica'];
  if (!Array.isArray(listaDeMemoria) || !listaDeMemoria.every((id) => typeof id === 'string' && ids.has(id)))
    return null;

  let janela: Arrumacao['janela'] = null;
  if (o['janela'] !== null) {
    const oj = objeto(o['janela']);
    if (oj === null || !pixels(oj['width'], 200) || !pixels(oj['height'], 150) || typeof oj['maximizada'] !== 'boolean')
      return null;
    janela = { width: oj['width'], height: oj['height'], maximizada: oj['maximizada'] };
  }

  return { versao: VERSAO_DA_ARRUMACAO, janela, chats, linhas, memoriaUnica: listaDeMemoria as ChatId[] };
}
