import type { Adaptador, ArquivoDeTexto, IaId, MensagemDaConversa, Relogio, Saude } from '../nucleo/tipos';
import { vigiarAteTerminar, type FimDaResposta } from '../nucleo/vigia';
import { comTempoLimite } from './tempo';

export const RESPOSTA_ESPERADA = 'OK';
export const TEXTO_DO_TESTE = `Teste da Janela Multi-IA.\nResponda só ${RESPOSTA_ESPERADA}.`;
export const TEMPO_POR_PASSO_MS = 60_000;
export const TEMPO_DA_RESPOSTA_MS = 120_000;

export type NomeDoPasso =
  'abrir-conversa-nova' | 'escrever' | 'enviar' | 'esperar-resposta' | 'ler-resposta' | 'ler-pergunta';

export interface ResultadoDoPasso {
  readonly passo: NomeDoPasso;
  readonly ok: boolean;
  readonly detalhe: string;
}

export const contemOK = (resposta: string): boolean => resposta.includes(RESPOSTA_ESPERADA);

/** Pra comparar a pergunta lida com a enviada: linha a linha, sem espaço nas pontas nem linha vazia. */
export const linhasDe = (texto: string): string =>
  texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .join('\n');

/** Pro teste logado: conta o que a janela via enquanto esperava a resposta. */
export interface Observador {
  /** Roda a cada leitura da espera; o que devolve entra na observação (ex.: os botões perto da caixa). */
  readonly sonda?: () => Promise<string>;
  /** Recebe uma linha cada vez que o que se vê muda. */
  readonly aoObservar: (linha: string) => void;
}

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface Lida {
  /** O que conta como mudança: nenhuma, sem OK, com OK ou erro. */
  readonly tipo: string;
  /** O que vai na linha: o tipo e o tamanho do texto. */
  readonly detalhe: string;
}

function lida(r: string | null): Lida {
  if (r === null) return { tipo: 'nenhuma', detalhe: 'nenhuma' };
  const tipo = contemOK(r) ? `com ${RESPOSTA_ESPERADA}` : `sem ${RESPOSTA_ESPERADA}`;
  return { tipo, detalhe: `${r.length} caractere${r.length === 1 ? '' : 's'}, ${tipo}` };
}

/**
 * Repassa as operações e, a cada leitura da espera, avisa o observador do que mudou: o gerando, o tipo da
 * resposta ou a sonda. O tamanho do texto vai na linha, mas sozinho não gera linha nova; senão cada
 * pedaço do streaming viraria uma. Não muda nada do que o adaptador devolve.
 */
class Espiao implements Adaptador {
  readonly ia: IaId;
  private readonly inicio: number;
  private resposta: Lida = { tipo: 'não lida', detalhe: 'não lida' };
  private chave: string | null = null;
  private linha = 'nada lido ainda';

  constructor(
    private readonly alvo: Adaptador,
    private readonly relogio: Relogio,
    private readonly observador: Observador,
  ) {
    this.ia = alvo.ia;
    this.inicio = relogio.agora();
  }

  abrirConversaNova(): Promise<void> {
    return this.alvo.abrirConversaNova();
  }

  escrever(texto: string): Promise<void> {
    return this.alvo.escrever(texto);
  }

  enviar(): Promise<void> {
    return this.alvo.enviar();
  }

  checarSaude(): Promise<Saude> {
    return this.alvo.checarSaude();
  }

  lerUltimaPergunta(): Promise<string | null> {
    return this.alvo.lerUltimaPergunta();
  }

  anexar(arquivo: ArquivoDeTexto): Promise<void> {
    return this.alvo.anexar(arquivo);
  }

  lerConversa(): Promise<readonly MensagemDaConversa[]> {
    return this.alvo.lerConversa();
  }

  conversaAtual(): string | null {
    return this.alvo.conversaAtual();
  }

  async lerUltimaResposta(): Promise<string | null> {
    try {
      const r = await this.alvo.lerUltimaResposta();
      this.resposta = lida(r);
      return r;
    } catch (e) {
      // O vigia não chama estaGerando depois de uma leitura que falhou: a linha sai daqui.
      this.resposta = { tipo: 'erro', detalhe: `erro (${mensagemDe(e)})` };
      await this.anotar('?');
      throw e;
    }
  }

  async estaGerando(): Promise<boolean> {
    try {
      const gerando = await this.alvo.estaGerando();
      await this.anotar(gerando ? 'sim' : 'não');
      return gerando;
    } catch (e) {
      await this.anotar(`erro (${mensagemDe(e)})`);
      throw e;
    }
  }

  /** Fecha com como terminou e o último estado visto, mesmo que não tenha mudado. */
  encerrar(fim: FimDaResposta): void {
    this.observador.aoObservar(`fim (${fim.como}) em ${fim.duracaoMs} ms: ${this.linha}`);
  }

  private async anotar(gerando: string): Promise<void> {
    let sonda: string | null = null;
    if (this.observador.sonda) {
      try {
        sonda = await this.observador.sonda();
      } catch (e) {
        sonda = `sonda falhou (${mensagemDe(e)})`;
      }
    }
    this.linha = `gerando ${gerando}; resposta ${this.resposta.detalhe}${sonda === null ? '' : `; perto da caixa: ${sonda}`}`;
    const chave = [gerando, this.resposta.tipo, sonda].join('\n');
    if (chave === this.chave) return;
    this.chave = chave;
    this.observador.aoObservar(`+${this.relogio.agora() - this.inicio} ms: ${this.linha}`);
  }
}

/** Gasta 1 mensagem na IA. Para no primeiro passo que falhar (os seguintes não fazem sentido). */
export async function testarAdaptador(
  adaptador: Adaptador,
  relogio: Relogio,
  aoPasso: (r: ResultadoDoPasso) => void,
  /** Quem cronometra os limites de cada passo; separado do `relogio` do vigia pra o teste controlar os dois. */
  relogioDeLimite: Relogio = relogio,
  /** Opcional: acompanha a espera da resposta (o teste logado usa pra ver o gerando e o botão de parar). */
  observador?: Observador,
): Promise<readonly ResultadoDoPasso[]> {
  const feitos: ResultadoDoPasso[] = [];
  const registrar = (r: ResultadoDoPasso): boolean => {
    feitos.push(r);
    aoPasso(r);
    return r.ok;
  };
  const passo = async (
    nome: NomeDoPasso,
    fazer: () => Promise<string>,
    limiteMs = TEMPO_POR_PASSO_MS,
  ): Promise<boolean> => {
    try {
      const detalhe = await comTempoLimite(fazer(), relogioDeLimite, limiteMs, nome);
      return registrar({ passo: nome, ok: true, detalhe });
    } catch (e) {
      return registrar({ passo: nome, ok: false, detalhe: mensagemDe(e) });
    }
  };

  let antes: string | null = null;
  if (
    !(await passo('abrir-conversa-nova', async () => {
      await adaptador.abrirConversaNova();
      antes = await adaptador.lerUltimaResposta();
      return 'conversa nova aberta';
    }))
  )
    return feitos;
  if (
    !(await passo('escrever', async () => {
      await adaptador.escrever(TEXTO_DO_TESTE);
      return 'texto digitado na caixa';
    }))
  )
    return feitos;
  if (
    !(await passo('enviar', async () => {
      await adaptador.enviar();
      return 'enviado';
    }))
  )
    return feitos;

  // A espera tem o plano B do próprio vigia; o limite de fora é só a rede de segurança.
  const esperou = await passo(
    'esperar-resposta',
    async () => {
      const espiao = observador === undefined ? null : new Espiao(adaptador, relogio, observador);
      const f = await vigiarAteTerminar({
        adaptador: espiao ?? adaptador,
        terminou: contemOK,
        respostaAntes: antes,
        relogio,
        opcoes: { tempoMaximoMs: TEMPO_DA_RESPOSTA_MS },
      });
      espiao?.encerrar(f);
      if (f.como !== 'marca') {
        throw new Error(
          `terminou como "${f.como}" (a resposta não trouxe ${RESPOSTA_ESPERADA})${f.ultimoErro ? `; último erro: ${f.ultimoErro}` : ''}`,
        );
      }
      return `resposta com ${RESPOSTA_ESPERADA} em ${f.duracaoMs} ms`;
    },
    TEMPO_DA_RESPOSTA_MS + TEMPO_POR_PASSO_MS,
  );
  if (!esperou) return feitos;

  await passo('ler-resposta', async () => {
    const r = await adaptador.lerUltimaResposta();
    if (r === null) throw new Error('lerUltimaResposta devolveu null depois de a IA responder');
    return `leu: ${JSON.stringify(r.length > 80 ? r.slice(0, 80) + '…' : r)}`;
  });
  await passo('ler-pergunta', async () => {
    const p = await adaptador.lerUltimaPergunta();
    if (p === null) throw new Error('não achei a pergunta enviada');
    // O texto é o do teste (nosso), então pode ir pro log quando vier diferente.
    if (linhasDe(p) !== linhasDe(TEXTO_DO_TESTE))
      throw new Error(`leu outra coisa: ${JSON.stringify(p.length > 120 ? p.slice(0, 120) + '…' : p)}`);
    return 'leu a pergunta igual ao texto enviado';
  });
  return feitos;
}
