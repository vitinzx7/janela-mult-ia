import type { Adaptador, Relogio } from '../nucleo/tipos';
import { vigiarAteTerminar } from '../nucleo/vigia';
import { comTempoLimite } from './tempo';

export const TEXTO_DO_TESTE = 'Teste da Janela Multi-IA.\nResponda só OK.';
export const TEMPO_POR_PASSO_MS = 60_000;
export const TEMPO_DA_RESPOSTA_MS = 120_000;

export type NomeDoPasso = 'abrir-conversa-nova' | 'escrever' | 'enviar' | 'esperar-resposta' | 'ler-resposta';

export interface ResultadoDoPasso {
  readonly passo: NomeDoPasso;
  readonly ok: boolean;
  readonly detalhe: string;
}

export const contemOK = (resposta: string): boolean => resposta.includes('OK');

/** Gasta 1 mensagem na IA. Para no primeiro passo que falhar (os seguintes não fazem sentido). */
export async function testarAdaptador(
  adaptador: Adaptador,
  relogio: Relogio,
  aoPasso: (r: ResultadoDoPasso) => void,
  /** Quem cronometra os limites de cada passo; separado do `relogio` do vigia pra o teste controlar os dois. */
  relogioDeLimite: Relogio = relogio,
): Promise<readonly ResultadoDoPasso[]> {
  const feitos: ResultadoDoPasso[] = [];
  const registrar = (r: ResultadoDoPasso): boolean => {
    feitos.push(r);
    aoPasso(r);
    return r.ok;
  };
  const passo = async (nome: NomeDoPasso, fazer: () => Promise<string>, limiteMs = TEMPO_POR_PASSO_MS): Promise<boolean> => {
    try {
      const detalhe = await comTempoLimite(fazer(), relogioDeLimite, limiteMs, nome);
      return registrar({ passo: nome, ok: true, detalhe });
    } catch (e) {
      return registrar({ passo: nome, ok: false, detalhe: e instanceof Error ? e.message : String(e) });
    }
  };

  let antes: string | null = null;
  if (!(await passo('abrir-conversa-nova', async () => {
    await adaptador.abrirConversaNova();
    antes = await adaptador.lerUltimaResposta();
    return 'conversa nova aberta';
  }))) return feitos;
  if (!(await passo('escrever', async () => {
    await adaptador.escrever(TEXTO_DO_TESTE);
    return 'texto digitado na caixa';
  }))) return feitos;
  if (!(await passo('enviar', async () => {
    await adaptador.enviar();
    return 'enviado';
  }))) return feitos;

  // A espera tem o plano B do próprio vigia; o limite de fora é só a rede de segurança.
  const esperou = await passo('esperar-resposta', async () => {
    const f = await vigiarAteTerminar({
      adaptador,
      terminou: contemOK,
      respostaAntes: antes,
      relogio,
      opcoes: { tempoMaximoMs: TEMPO_DA_RESPOSTA_MS },
    });
    if (f.como !== 'marca') {
      throw new Error(`terminou como "${f.como}" (a resposta não trouxe OK)${f.ultimoErro ? `; último erro: ${f.ultimoErro}` : ''}`);
    }
    return `resposta com OK em ${f.duracaoMs} ms`;
  }, TEMPO_DA_RESPOSTA_MS + TEMPO_POR_PASSO_MS);
  if (!esperou) return feitos;

  await passo('ler-resposta', async () => {
    const r = await adaptador.lerUltimaResposta();
    if (r === null) throw new Error('lerUltimaResposta devolveu null depois de a IA responder');
    return `leu: ${JSON.stringify(r.length > 80 ? r.slice(0, 80) + '…' : r)}`;
  });
  return feitos;
}
