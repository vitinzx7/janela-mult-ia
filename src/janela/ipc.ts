// Contrato entre a barra e o processo principal. Sem electron: tudo aqui é puro e testado.
import type { IaId } from '../nucleo/tipos';
import { IAS } from '../nucleo/tipos';
import type { Luz } from './semaforo';
import type { ResultadoDoPasso } from './teste-adaptadores';

// Os mesmos nomes estão escritos à mão em preload-barra.ts (o preload sandboxed não importa
// arquivo local); um teste confere que os dois lados batem.
export const CANAL_PEDIR_ESTADO = 'janela:pedir-estado';
export const CANAL_COMANDO = 'janela:comando';
export const CANAL_ESTADO = 'janela:estado';

export type Comando =
  | { readonly tipo: 'alternar-visivel'; readonly ia: IaId }
  | { readonly tipo: 'alternar-aberto'; readonly ia: IaId }
  | { readonly tipo: 'testar-adaptadores' };

export interface PainelNaBarra {
  readonly ia: IaId;
  readonly nome: string;
  readonly aberto: boolean;
  readonly visivel: boolean;
  readonly luz: Luz;
  readonly teste: readonly ResultadoDoPasso[];
}

export interface EstadoDaBarra {
  readonly paineis: readonly PainelNaBarra[];
  readonly testando: boolean;
}

/** A barra é "de fora" do ponto de vista de confiança: o que ela manda é conferido campo a campo. */
export function validarComando(x: unknown): Comando | null {
  if (typeof x !== 'object' || x === null) return null;
  const o = x as Record<string, unknown>;
  if (o['tipo'] === 'testar-adaptadores') return { tipo: 'testar-adaptadores' };
  if (o['tipo'] === 'alternar-visivel' || o['tipo'] === 'alternar-aberto') {
    const ia = o['ia'];
    if (typeof ia === 'string' && (IAS as readonly string[]).includes(ia)) {
      return { tipo: o['tipo'], ia: ia as IaId };
    }
  }
  return null;
}

export interface InfoDoRemetente {
  readonly idDoRemetente: number;
  readonly idDaBarra: number;
  /** URL do quadro que mandou a mensagem (event.senderFrame.url). */
  readonly urlDoQuadro: string;
  readonly urlDaBarra: string;
  /** true só se o quadro é o principal do webContents (não um iframe). */
  readonly quadroPrincipal: boolean;
}

/** IPC só vale se vier do webContents da barra, do quadro principal, e ainda na página da barra. */
export function remetenteValido(i: InfoDoRemetente): boolean {
  return i.idDoRemetente === i.idDaBarra && i.quadroPrincipal && i.urlDoQuadro === i.urlDaBarra;
}
