import type { Relogio } from '../../src/nucleo/tipos';

/** Tempo virtual: esperar() só avança o relógio e resolve na hora. */
export class RelogioFalso implements Relogio {
  private t = 0;

  agora(): number {
    return this.t;
  }

  avancar(ms: number): void {
    this.t += ms;
  }

  /** Freio: laço sem fim num código sob teste estoura aqui em vez de travar o processo. */
  constructor(private readonly limiteMs = 3_600_000) {}

  async esperar(ms: number): Promise<void> {
    this.avancar(ms);
    if (this.t > this.limiteMs) throw new Error('relogio falso passou do limite: laco sem fim?');
  }
}
