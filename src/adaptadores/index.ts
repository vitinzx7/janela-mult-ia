import type { Adaptador, IaId } from '../nucleo/tipos';
import { AdaptadorWeb } from './adaptador-web';
import type { Pagina } from './pagina';

/** Cria o adaptador do site da IA em cima da página do painel. */
export function criarAdaptador(ia: IaId, pagina: Pagina): Adaptador {
  return new AdaptadorWeb(ia, pagina);
}
