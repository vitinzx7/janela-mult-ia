import type { Adaptador, IaId, Relogio, Saude } from '../../src/nucleo/tipos';

export interface Quadro {
  /** Instante (ms depois do enviar) a partir do qual o quadro vale. */
  readonly emMs: number;
  /** null = a resposta nova ainda não apareceu; a tela continua mostrando a anterior. */
  readonly texto: string | null;
  readonly gerando: boolean;
}

export class AdaptadorFalso implements Adaptador {
  readonly escritos: string[] = [];
  readonly enviados: string[] = [];
  conversasNovas = 0;
  saude: Saude = { ok: true };
  /** Responde conforme o que foi enviado; null = a IA fica quieta (até um responderCom). */
  aoEnviar?: (enviado: string) => readonly Quadro[] | null;
  /** Roda no meio de cada lerUltimaResposta, pra simular algo que acontece durante a leitura. */
  aoLer?: () => void;

  private caixa = '';
  /** O que estava na tela quando a troca atual começou. */
  private resposta: string | null = null;
  private roteiro: readonly Quadro[] = [];
  private t0 = 0;
  private falhas = 0;
  private enviouAlgo = false;

  constructor(
    readonly ia: IaId,
    private readonly relogio: Relogio,
  ) {}

  /** Resposta que já existe antes de qualquer envio (conversa com histórico). */
  definirRespostaAnterior(texto: string | null): void {
    this.resposta = texto;
  }

  /** Roteiro da troca atual, contado a partir do último enviar. O próximo enviar começa sem roteiro. */
  responderCom(quadros: readonly Quadro[]): void {
    this.roteiro = quadros;
  }

  falharProximasLeituras(n: number): void {
    this.falhas = n;
  }

  async abrirConversaNova(): Promise<void> {
    this.resposta = null;
    this.roteiro = [];
    this.caixa = '';
    this.enviouAlgo = false;
    this.conversasNovas++;
  }

  async escrever(texto: string): Promise<void> {
    this.escritos.push(texto);
    this.caixa += texto;
  }

  async enviar(): Promise<void> {
    const enviado = this.caixa;
    this.enviados.push(enviado);
    this.caixa = '';
    // Como num chat de verdade: a resposta que estava na tela fica lá até a nova aparecer.
    this.resposta = this.naTela();
    this.t0 = this.relogio.agora();
    this.roteiro = this.aoEnviar?.(enviado) ?? [];
    this.enviouAlgo = true;
  }

  async lerUltimaResposta(): Promise<string | null> {
    this.talvezFalhar();
    this.aoLer?.();
    return this.naTela();
  }

  async estaGerando(): Promise<boolean> {
    this.talvezFalhar();
    return this.quadroAtual()?.gerando ?? false;
  }

  async checarSaude(): Promise<Saude> {
    return this.saude;
  }

  private naTela(): string | null {
    return this.quadroAtual()?.texto ?? this.resposta;
  }

  private quadroAtual(): Quadro | null {
    if (!this.enviouAlgo) return null;
    const decorrido = this.relogio.agora() - this.t0;
    let valido: Quadro | null = null;
    for (const q of this.roteiro) if (q.emMs <= decorrido) valido = q;
    return valido;
  }

  private talvezFalhar(): void {
    if (this.falhas > 0) {
      this.falhas--;
      throw new Error('falha injetada na leitura');
    }
  }
}
