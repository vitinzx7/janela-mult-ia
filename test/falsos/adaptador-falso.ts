import type { Adaptador, ArquivoDeTexto, IaId, MensagemDaConversa, Relogio, Saude } from '../../src/nucleo/tipos';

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
  /** O que o Vitin mandou digitando direto no site (sem passar pela janela). */
  readonly doVitin: string[] = [];
  /** Os arquivos anexados na caixa, na ordem. */
  readonly anexos: ArquivoDeTexto[] = [];
  /** Se não for null, o próximo anexar falha com esta mensagem (e volta a null). */
  falhaAoAnexar: string | null = null;
  /** A conversa que lerConversa devolve (o teste monta). */
  conversa: MensagemDaConversa[] = [];
  /** O id da conversa aberta (o que o endereço diria); null = conversa nova. */
  conversaAtualId: string | null = null;
  conversasNovas = 0;
  saude: Saude = { ok: true };
  /** Responde conforme o que foi enviado; null = a IA fica quieta (até um responderCom). */
  aoEnviar?: (enviado: string) => readonly Quadro[] | null;
  /** Roda no meio de cada lerUltimaResposta, pra simular algo que acontece durante a leitura. */
  aoLer?: () => void;

  private caixa = '';
  /** A última mensagem enviada na conversa (pela janela ou pelo Vitin). */
  private pergunta: string | null = null;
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
    this.pergunta = null;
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
    this.comecarTroca(enviado, this.aoEnviar?.(enviado) ?? []);
  }

  /** O Vitin digitou e enviou direto no site; a IA responde conforme os quadros (contados a partir de agora). */
  vitinMandou(texto: string, quadros: readonly Quadro[]): void {
    this.doVitin.push(texto);
    this.comecarTroca(texto, quadros);
  }

  private comecarTroca(pergunta: string, quadros: readonly Quadro[]): void {
    // Como num chat de verdade: a resposta que estava na tela fica lá até a nova aparecer.
    this.resposta = this.naTela();
    this.pergunta = pergunta;
    this.t0 = this.relogio.agora();
    this.roteiro = quadros;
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

  async lerUltimaPergunta(): Promise<string | null> {
    this.talvezFalhar();
    return this.pergunta;
  }

  conversaAtual(): string | null {
    return this.conversaAtualId;
  }

  async lerConversa(): Promise<readonly MensagemDaConversa[]> {
    this.talvezFalhar();
    return [...this.conversa];
  }

  async anexar(arquivo: ArquivoDeTexto): Promise<void> {
    const falha = this.falhaAoAnexar;
    this.falhaAoAnexar = null;
    if (falha !== null) throw new Error(falha);
    this.anexos.push(arquivo);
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
