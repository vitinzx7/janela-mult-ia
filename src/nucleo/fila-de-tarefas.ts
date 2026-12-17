// Fila de tarefas (v2): quantas tarefas rodam ao mesmo tempo e quem é a próxima a começar. Não é a fila de
// aprovação (fila.ts): esta não espera o OK de ninguém, só decide quando abrir o chat de uma tarefa nova.
// Aqui só se decide: quem abre o chat, escreve o pedido e envia é a janela.
import type { Tarefa, TarefaId } from './tipos';

/** Decidido pelo Vitin (17/12): 2 tarefas rodando ao mesmo tempo. Cada chat pesa uns 300 MB e a máquina tem 5,5 GB. */
export const LIMITE_PADRAO_DA_FILA = 2;

/**
 * Começo que falhou (o site não carregou, o login caiu, a caixa sumiu) só tenta de novo depois disso, pra não
 * martelar o site. A espera dobra a cada falha seguida da mesma tarefa, até ESPERA_MAXIMA_MS.
 */
export const ESPERA_DEPOIS_DE_FALHAR_MS = 30_000;
export const ESPERA_MAXIMA_MS = 600_000;

/**
 * Ocupa vaga quem está gerando: rodando ou travou. Travou ainda está gerando no site (o botão de parar
 * continua aceso), então o chat não pode ser descarregado e a vaga continua ocupada.
 */
export function ocupaVaga(t: Tarefa): boolean {
  return t.estado === 'rodando' || t.estado === 'travou';
}

/** Chat gerando nunca é descarregado: só fecha depois que a IA para de gerar. */
export function podeDescarregar(t: Tarefa): boolean {
  return !ocupaVaga(t);
}

/**
 * As vagas. Uma tarefa começando (a janela está abrindo o chat e escrevendo o pedido) já ocupa vaga, mesmo
 * que no núcleo de tarefas ela ainda esteja na fila: senão duas olhadas seguidas chamariam a mesma vaga duas
 * vezes. A ordem da fila é a ordem em que as tarefas foram criadas.
 *
 * O limite só segura o que a janela começa sozinha. Se o Vitin escreve numa tarefa que estava aguardando, ela
 * volta a rodar mesmo com as vagas cheias: o que ele digita e envia é o OK dele.
 */
export class FilaDeTarefas {
  private readonly comecando = new Set<TarefaId>();
  /** Quem falhou ao começar e até quando espera pra tentar de novo. */
  private readonly esperando = new Map<TarefaId, number>();
  /** Quantas vezes seguidas cada tarefa falhou ao começar. */
  private readonly falhas = new Map<TarefaId, number>();

  constructor(readonly limite: number = LIMITE_PADRAO_DA_FILA) {
    if (!Number.isInteger(limite) || limite < 1) throw new Error(`limite da fila inválido: ${limite}`);
  }

  /** Vagas ocupadas agora: as tarefas gerando e as que estão começando. */
  ocupadas(tarefas: readonly Tarefa[]): number {
    return tarefas.filter((t) => ocupaVaga(t) || (t.estado === 'na-fila' && this.comecando.has(t.id))).length;
  }

  /** A posição de cada tarefa que espera vaga (1 = a próxima). Quem já está começando não espera mais. */
  posicoes(tarefas: readonly Tarefa[]): ReadonlyMap<TarefaId, number> {
    const posicoes = new Map<TarefaId, number>();
    for (const t of tarefas) {
      if (t.estado === 'na-fila' && !this.comecando.has(t.id)) posicoes.set(t.id, posicoes.size + 1);
    }
    return posicoes;
  }

  /**
   * Quem pode começar agora: as primeiras da fila, até encher as vagas. Já ficam marcadas como começando; a
   * janela avisa com `comecou` ou `falhou`. Quem falhou há pouco fica de fora até a espera passar.
   */
  chamar(tarefas: readonly Tarefa[], agora: number): readonly TarefaId[] {
    let livres = this.limite - this.ocupadas(tarefas);
    const chamadas: TarefaId[] = [];
    for (const t of tarefas) {
      if (livres <= 0) break;
      if (t.estado !== 'na-fila' || this.comecando.has(t.id)) continue;
      if ((this.esperando.get(t.id) ?? 0) > agora) continue;
      this.comecando.add(t.id);
      this.esperando.delete(t.id);
      chamadas.push(t.id);
      livres--;
    }
    return chamadas;
  }

  estaComecando(id: TarefaId): boolean {
    return this.comecando.has(id);
  }

  /** A tarefa começou (o pedido foi escrito): agora quem diz se ela ocupa vaga é o estado dela. */
  comecou(id: TarefaId): void {
    this.comecando.delete(id);
    this.falhas.delete(id);
  }

  /** Não deu pra começar: a tarefa volta pra fila, no mesmo lugar, e só é chamada de novo depois da espera. */
  falhou(id: TarefaId, agora: number): void {
    this.comecando.delete(id);
    const n = (this.falhas.get(id) ?? 0) + 1;
    this.falhas.set(id, n);
    this.esperando.set(id, agora + Math.min(ESPERA_DEPOIS_DE_FALHAR_MS * 2 ** (n - 1), ESPERA_MAXIMA_MS));
  }
}
