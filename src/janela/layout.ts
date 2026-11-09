import type { IaId } from '../nucleo/tipos';

export interface Retangulo {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Layout {
  readonly barra: Retangulo;
  /** Só os painéis visíveis aparecem aqui. */
  readonly paineis: Readonly<Partial<Record<IaId, Retangulo>>>;
}

/** Barra fina em cima ocupando a largura toda; embaixo, os painéis visíveis lado a lado, sem sobra de pixel. */
export function calcularLayout(
  largura: number,
  altura: number,
  alturaBarra: number,
  visiveis: readonly IaId[],
): Layout {
  const larg = Math.max(0, Math.floor(largura));
  const alt = Math.max(0, Math.floor(altura));
  const hBarra = Math.min(Math.max(0, Math.floor(alturaBarra)), alt);
  const hPaineis = alt - hBarra;
  const paineis: Partial<Record<IaId, Retangulo>> = {};
  const n = visiveis.length;
  let x = 0;
  visiveis.forEach((ia, i) => {
    // O resto da divisão é distribuído de 1 em 1 px pros primeiros, pra somar a largura exata.
    const w = Math.floor(larg / n) + (i < larg % n ? 1 : 0);
    paineis[ia] = { x, y: hBarra, width: w, height: hPaineis };
    x += w;
  });
  return { barra: { x: 0, y: 0, width: larg, height: hBarra }, paineis };
}
