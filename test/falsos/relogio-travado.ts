import type { Relogio } from '../../src/nucleo/tipos';

/** Cada esperar() fica pendente até alguém chamar disparar(): simula o tempo limite estourando sob controle do teste. */
export class RelogioTravado implements Relogio {
  private readonly pendentes: (() => void)[] = [];

  agora(): number {
    return 0;
  }

  esperar(_ms: number): Promise<void> {
    return new Promise((resolver) => this.pendentes.push(resolver));
  }

  disparar(): void {
    for (const r of this.pendentes.splice(0)) r();
  }
}

/** Deixa as promessas pendentes andarem o que der, sem esperar tempo de verdade. */
export const soltar = (): Promise<void> => new Promise((r) => setImmediate(r));
