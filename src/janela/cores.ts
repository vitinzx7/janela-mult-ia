// A cor de cada grupo, pra o Vitin não se perder: o contorno dos chats do grupo, o plug e o cartão na Config
// usam a mesma. Sem electron: só a escolha da cor, testada. A cor fica estável enquanto o grupo cresce, junta
// ou se parte: quem entra herda; ao juntar, fica a da maioria; ao partir, o pedaço maior fica com a cor.
import type { ChatId } from './mesa';

/** As cores dos grupos, na ordem em que são dadas. Longe das cores das IAs (laranja, verde e azul). */
export const CORES_DOS_GRUPOS: readonly { readonly nome: string; readonly hex: string }[] = [
  { nome: 'violeta', hex: '#a78bfa' },
  { nome: 'amarelo', hex: '#facc15' },
  { nome: 'rosa', hex: '#f472b6' },
  { nome: 'ciano', hex: '#22d3ee' },
  { nome: 'lima', hex: '#a3e635' },
  { nome: 'laranja', hex: '#fb923c' },
  { nome: 'vermelho', hex: '#f87171' },
  { nome: 'cinza', hex: '#d4d4d8' },
];

/**
 * Dá uma cor (o índice em CORES_DOS_GRUPOS) a cada chat que está em grupo, a partir das cores de antes.
 * Grupos maiores escolhem primeiro. Cada um fica com a cor que mais aparece entre os chats dele, se ela ainda
 * estiver livre; senão (grupo novo, ou o pedaço menor de um grupo que se partiu), com a primeira livre. Chat
 * sem grupo não tem cor.
 */
export function coresDosGrupos(
  grupos: readonly (readonly ChatId[])[],
  antes: ReadonlyMap<ChatId, number>,
): Map<ChatId, number> {
  const total = CORES_DOS_GRUPOS.length;
  const cores = new Map<ChatId, number>();
  const usadas = new Set<number>();
  const semCor: (readonly ChatId[])[] = [];
  const pintar = (g: readonly ChatId[], k: number): void => {
    usadas.add(k);
    for (const c of g) cores.set(c, k);
  };
  for (const g of [...grupos].sort((a, b) => b.length - a.length)) {
    const conta = new Map<number, number>();
    for (const c of g) {
      const k = antes.get(c);
      if (k !== undefined && !usadas.has(k)) conta.set(k, (conta.get(k) ?? 0) + 1);
    }
    const melhor = [...conta.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
    if (melhor === undefined) semCor.push(g);
    else pintar(g, melhor[0]);
  }
  for (const g of semCor) {
    let k = 0;
    while (k < total && usadas.has(k)) k++;
    // Mais grupos que cores: repete o ciclo (não acontece no uso normal).
    pintar(g, k < total ? k : usadas.size % total);
  }
  return cores;
}
