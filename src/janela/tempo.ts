import type { Relogio } from '../nucleo/tipos';

export const relogioReal: Relogio = {
  agora: () => Date.now(),
  esperar: (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
};

export class ErroTempoLimite extends Error {
  constructor(rotulo: string, ms: number) {
    super(`${rotulo}: sem resposta em ${ms} ms`);
    this.name = 'ErroTempoLimite';
  }
}

const ESTOUROU = Symbol('estourou');

/** Corre a promessa contra o relógio. Página travada vira erro, em vez de travar quem espera. */
export async function comTempoLimite<T>(
  promessa: Promise<T>,
  relogio: Relogio,
  ms: number,
  rotulo: string,
): Promise<T> {
  // Se a promessa falhar depois do limite, ninguém mais está ouvindo: evita rejeição sem tratamento.
  promessa.catch(() => undefined);
  const r = await Promise.race([promessa, relogio.esperar(ms).then(() => ESTOUROU)]);
  if (r === ESTOUROU) throw new ErroTempoLimite(rotulo, ms);
  return r as T;
}
