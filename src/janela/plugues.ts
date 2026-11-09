// Onde o cabo de uma linha encosta em cada chat: o lado do quadro virado pro outro e o ponto ao longo dessa
// beira. Sem electron: só geometria, testada. A mesa desenha o cabo entre os dois pontos (no vão entre os
// chats) e cada moldura desenha o plugue na própria borda, que aparece mesmo quando o vão é estreito.
import { ALTURA_TITULO, type Retangulo } from './mesa';

export type Lado = 'esquerda' | 'direita' | 'cima' | 'baixo';

export interface Ponta {
  readonly lado: Lado;
  /** Onde, ao longo da beira, a partir do canto de cima (lados) ou da esquerda (cima e baixo) do quadro. */
  readonly pos: number;
  /** O ponto na beira, em coordenadas da janela. */
  readonly x: number;
  readonly y: number;
}

/** Folga das pontas em relação aos cantos (e, nos lados, abaixo da barra de título). */
const FOLGA = 24;

const limitar = (v: number, min: number, max: number): number => Math.max(min, Math.min(v, max));

/** O ponto ao longo de um eixo: o meio do trecho que os dois quadros dividem; sem trecho em comum, o mais perto do outro. */
function aoLongo(ini: number, fim: number, outroIni: number, outroFim: number, min: number): number {
  const de = Math.max(ini, outroIni);
  const ate = Math.min(fim, outroFim);
  const alvo = ate - de >= 2 * FOLGA ? (de + ate) / 2 : (outroIni + outroFim) / 2;
  return Math.round(limitar(alvo, ini + min, fim - FOLGA));
}

/** As duas pontas do cabo entre os quadros a e b: cada uma no lado virado pro outro. */
export function pontasDaLinha(a: Retangulo, b: Retangulo): { readonly a: Ponta; readonly b: Ponta } {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    // Lado a lado: o cabo sai da direita de um e entra na esquerda do outro, longe da barra de título.
    const [esq, dir] = dx >= 0 ? [a, b] : [b, a];
    const yE = aoLongo(esq.y, esq.y + esq.height, dir.y, dir.y + dir.height, ALTURA_TITULO + FOLGA / 2);
    const yD = aoLongo(dir.y, dir.y + dir.height, esq.y, esq.y + esq.height, ALTURA_TITULO + FOLGA / 2);
    const pE: Ponta = { lado: 'direita', pos: yE - esq.y, x: esq.x + esq.width, y: yE };
    const pD: Ponta = { lado: 'esquerda', pos: yD - dir.y, x: dir.x, y: yD };
    return dx >= 0 ? { a: pE, b: pD } : { a: pD, b: pE };
  }
  // Um em cima do outro: sai de baixo do de cima e entra em cima do de baixo.
  const [alto, baixo] = dy >= 0 ? [a, b] : [b, a];
  const xA = aoLongo(alto.x, alto.x + alto.width, baixo.x, baixo.x + baixo.width, FOLGA);
  const xB = aoLongo(baixo.x, baixo.x + baixo.width, alto.x, alto.x + alto.width, FOLGA);
  const pA: Ponta = { lado: 'baixo', pos: xA - alto.x, x: xA, y: alto.y + alto.height };
  const pB: Ponta = { lado: 'cima', pos: xB - baixo.x, x: xB, y: baixo.y };
  return dy >= 0 ? { a: pA, b: pB } : { a: pB, b: pA };
}
