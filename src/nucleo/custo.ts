// Estimativa grosseira: ~4 caracteres por token. Cada modelo tem seu tokenizador e o
// português costuma gastar um pouco mais, então serve pra comparar envios, não pra contar.
export const CARACTERES_POR_TOKEN = 4;

export function estimarTokens(texto: string): number {
  return Math.ceil(texto.length / CARACTERES_POR_TOKEN);
}
