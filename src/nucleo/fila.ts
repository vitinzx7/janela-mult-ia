import { randomUUID } from 'node:crypto';
import { estimarTokens } from './custo';
import type { ChatId, EnvioPendente } from './tipos';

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

  /** Tira todo envio que vem do chat, vai pra ele ou é sobre ele. */
  descartarEnvolvendo(id: ChatId): EnvioPendente[] {
    return this.descartarSe((e) => e.origem === id || e.destino === id || e.sobre === id);
  }

  /** Tira os envios entre os dois: de um pro outro, ou pra um e sobre o outro. */
  descartarEntre(a: ChatId, b: ChatId): EnvioPendente[] {
    const outro = (e: EnvioPendente): ChatId | null => e.origem ?? e.sobre;
    return this.descartarSe((e) => (e.destino === a && outro(e) === b) || (e.destino === b && outro(e) === a));
  }

  private descartarSe(sai: (e: EnvioPendente) => boolean): EnvioPendente[] {
    const removidos = this.envios.filter(sai);
    this.envios = this.envios.filter((e) => !sai(e));
    return removidos;
  }
}
