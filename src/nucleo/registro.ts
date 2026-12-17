// Registro de decisões (v2): o que o Vitin aprovou e recusou na Aprovação. Quem escreve é a janela, nunca
// uma IA: cada linha diz o tipo do envio e entre quais chats, sem o texto do envio. Só acrescenta.
// Vai pro coordenador junto com os boletins (CLAUDE.md, "Coordenador").

export type Decisao = 'aprovado' | 'recusado';

export interface DecisaoRegistrada {
  /** 1, 2, 3... na ordem em que o Vitin decidiu. */
  readonly numero: number;
  readonly em: number;
  readonly decisao: Decisao;
  /** O que era, nas palavras da janela ("pedido de boletim da tarefa X"). */
  readonly oQue: string;
}

/** Quantas decisões vão pro coordenador, no máximo (as mais recentes). As de depois do último boletim dele vão sempre. */
export const DECISOES_PRO_COORDENADOR = 50;

/** Uma linha do registro é curta: o que passar disso é cortado. */
const LIMITE_DA_LINHA = 300;

export class RegistroDeDecisoes {
  private readonly itens: DecisaoRegistrada[] = [];

  anotar(decisao: Decisao, oQue: string, em: number): DecisaoRegistrada {
    const linha = oQue.replace(/\s+/g, ' ').trim();
    const item: DecisaoRegistrada = Object.freeze({
      numero: this.itens.length + 1,
      em,
      decisao,
      oQue: linha.length <= LIMITE_DA_LINHA ? linha : `${linha.slice(0, LIMITE_DA_LINHA - 1)}…`,
    });
    this.itens.push(item);
    return item;
  }

  /** Do primeiro ao último. */
  todas(): readonly DecisaoRegistrada[] {
    return [...this.itens];
  }

  /** O número da última decisão (0 se ainda não tem nenhuma). */
  get ultimo(): number {
    return this.itens.length;
  }

  /**
   * O que vai pro coordenador: as últimas DECISOES_PRO_COORDENADOR, mas nunca menos que todas as de depois de
   * `depoisDe` (o número da última decisão que o boletim do coordenador anterior já tinha visto).
   */
  proCoordenador(depoisDe: number): readonly DecisaoRegistrada[] {
    const inicio = Math.max(0, Math.min(depoisDe, this.itens.length - DECISOES_PRO_COORDENADOR));
    return this.itens.slice(inicio);
  }
}

/** "17/12 14:20", na hora da máquina. */
export function horaLocal(em: number): string {
  const d = new Date(em);
  const dois = (n: number): string => String(n).padStart(2, '0');
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** O registro em texto, uma decisão por linha. `deFora` diz quantas mais antigas ficaram de fora. */
export function registroEmTexto(
  itens: readonly DecisaoRegistrada[],
  deFora: number,
  hora: (em: number) => string = horaLocal,
): string {
  if (itens.length === 0) return 'Nenhuma decisão ainda.';
  const linhas = itens.map((d) => `- ${hora(d.em)} ${d.decisao}: ${d.oQue}`);
  return deFora > 0 ? [`(${deFora} decisões mais antigas ficaram de fora)`, ...linhas].join('\n') : linhas.join('\n');
}
