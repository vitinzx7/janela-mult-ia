import { randomUUID } from 'node:crypto';
import { estimarTokens } from './custo';
import type { EnvioPendente, IaId } from './tipos';

/** Envios que esperam o OK do Vitin. O que sai daqui é congelado: o texto aprovado é o da prévia. */
export class FilaDeAprovacao {
  private envios: EnvioPendente[] = [];

  constructor(private readonly gerarId: () => string = randomUUID) {}

  adicionar(dados: Omit<EnvioPendente, 'id' | 'tokensEstimados'>): EnvioPendente {
    const envio: EnvioPendente = Object.freeze({
      ...dados,
      id: this.gerarId(),
      tokensEstimados: estimarTokens(dados.texto),
    });
    this.envios.push(envio);
    return envio;
  }

  pendentes(): readonly EnvioPendente[] {
    return [...this.envios];
  }

  pegar(id: string): EnvioPendente | undefined {
    return this.envios.find((e) => e.id === id);
  }

  remover(id: string): EnvioPendente | undefined {
    const i = this.envios.findIndex((e) => e.id === id);
    if (i < 0) return undefined;
    return this.envios.splice(i, 1)[0];
  }

  descartarEnvolvendo(ia: IaId): EnvioPendente[] {
    const removidos = this.envios.filter((e) => e.origem === ia || e.destino === ia);
    this.envios = this.envios.filter((e) => e.origem !== ia && e.destino !== ia);
    return removidos;
  }
}
