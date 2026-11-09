import type { Adaptador, IaId } from '../nucleo/tipos';
import type { Pagina } from './pagina';

/** Cria o adaptador do site da IA em cima da página do painel. */
export function criarAdaptador(ia: IaId, _pagina: Pagina): Adaptador {
  throw new Error(`adaptador de ${ia} ainda não implementado`);
}
