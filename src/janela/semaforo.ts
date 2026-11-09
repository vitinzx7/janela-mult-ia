import type { Adaptador, Relogio, Saude } from '../nucleo/tipos';
import { comTempoLimite } from './tempo';

/** cinza = painel fechado ou ainda não checado. */
export type Cor = 'verde' | 'vermelha' | 'cinza';

export interface Luz {
  readonly cor: Cor;
  /** O que falta (ex.: caixa, login). Vazio fora do vermelho. */
  readonly faltando: readonly string[];
}

export const LUZ_CINZA: Luz = { cor: 'cinza', faltando: [] };
export const TEMPO_LIMITE_SAUDE_MS = 4000;
export const INTERVALO_SEMAFORO_MS = 5000;

export function luzDaSaude(s: Saude): Luz {
  return s.ok ? { cor: 'verde', faltando: [] } : { cor: 'vermelha', faltando: [...s.faltando] };
}

export function descreverLuz(l: Luz): string {
  return l.cor === 'vermelha' ? `vermelha (${l.faltando.join(', ')})` : l.cor;
}

/** Fonte de um painel: adaptador pronto, motivo de não ter adaptador, ou null = painel fechado/ainda carregando. */
export type FonteDoPainel = { readonly adaptador: Adaptador } | { readonly erro: string } | null;

/** Uma luz por chat (claude-1, claude-2...): os chats nascem e somem, então a lista é lida a cada ciclo. */
export interface DepsSemaforo {
  fonte(id: string): FonteDoPainel;
  ids(): readonly string[];
  readonly relogio: Relogio;
  readonly tempoLimiteMs?: number;
  aoMudar(id: string, antes: Luz, depois: Luz): void;
}

export class Semaforo {
  private readonly luzes = new Map<string, Luz>();
  private emAndamento: Promise<void> | null = null;

  constructor(private readonly deps: DepsSemaforo) {}

  luz(id: string): Luz {
    return this.luzes.get(id) ?? LUZ_CINZA;
  }

  /** Chat fechado de vez: a luz dele sai da lista, sem aviso. */
  esquecer(id: string): void {
    this.luzes.delete(id);
  }

  /** Um ciclo: checa todos os painéis ao mesmo tempo. Se já tem ciclo rodando, devolve o mesmo (sem empilhar). */
  ciclo(): Promise<void> {
    this.emAndamento ??= this.rodar().finally(() => {
      this.emAndamento = null;
    });
    return this.emAndamento;
  }

  /** Painel acabou de fechar: volta a cinza na hora, sem esperar o próximo ciclo. */
  resetar(id: string): void {
    this.definir(id, LUZ_CINZA);
  }

  private async rodar(): Promise<void> {
    await Promise.all(this.deps.ids().map((id) => this.checar(id)));
  }

  private async checar(ia: string): Promise<void> {
    const fonte = this.deps.fonte(ia);
    if (fonte === null) return this.definir(ia, LUZ_CINZA);
    if ('erro' in fonte) return this.definir(ia, { cor: 'vermelha', faltando: [fonte.erro] });
    let luz: Luz;
    try {
      const saude = await comTempoLimite(
        fonte.adaptador.checarSaude(),
        this.deps.relogio,
        this.deps.tempoLimiteMs ?? TEMPO_LIMITE_SAUDE_MS,
        `checarSaude(${ia})`,
      );
      luz = luzDaSaude(saude);
    } catch (e) {
      luz = { cor: 'vermelha', faltando: [e instanceof Error ? e.message : String(e)] };
    }
    // O painel pode ter sido fechado enquanto esperávamos: não ressuscita a luz.
    if (this.deps.fonte(ia) === null) return this.definir(ia, LUZ_CINZA);
    this.definir(ia, luz);
  }

  private definir(ia: string, depois: Luz): void {
    const antes = this.luz(ia);
    this.luzes.set(ia, depois);
    if (antes.cor !== depois.cor || antes.faltando.join('\n') !== depois.faltando.join('\n')) {
      this.deps.aoMudar(ia, antes, depois);
    }
  }
}
