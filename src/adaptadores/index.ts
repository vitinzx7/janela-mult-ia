import type { IaId } from '../nucleo/tipos';
import { AdaptadorWeb, type AdaptadorDoSite } from './adaptador-web';
import type { Pagina } from './pagina';

export type { AdaptadorDoSite } from './adaptador-web';

/** Cria o adaptador do site da IA em cima da página do painel. */
export function criarAdaptador(ia: IaId, pagina: Pagina): AdaptadorDoSite {
  return new AdaptadorWeb(ia, pagina);
}
