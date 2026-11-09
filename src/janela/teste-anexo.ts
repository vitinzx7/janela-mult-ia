// Teste do anexo: mede, logado, se o programa consegue anexar um arquivo na caixa de cada site.
// Não envia nada. Abre conversa nova (pra não mexer na conversa aberta), tenta cada jeito de anexar
// e para no primeiro que faz o nome do arquivo aparecer na página. O arquivo fica na caixa, sem enviar.
import type { MedidorDeAnexo } from '../adaptadores/adaptador-web';
import { JEITOS_DE_ANEXAR, type ArquivoDeTexto, type JeitoDeAnexar } from '../adaptadores/scripts';
import type { Relogio } from '../nucleo/tipos';
import { comTempoLimite } from './tempo';

/** Quanto esperar o nome aparecer depois de cada jeito, antes de tentar o próximo. */
export const ESPERA_DO_ANEXO_MS = 8_000;
const PASSO_DO_OLHAR_MS = 250;
/** Limite de cada chamada à página (abrir conversa nova espera a caixa por até 20 s). */
export const TEMPO_DA_CHAMADA_MS = 30_000;

export const CONTEUDO_DO_TESTE = 'Arquivo de teste da Janela Multi-IA (teste do anexo). Pode apagar.';

export interface AlvoDoTesteDeAnexo extends MedidorDeAnexo {
  abrirConversaNova(): Promise<void>;
}

export interface ResultadoDoAnexo {
  /** O jeito que fez o arquivo aparecer na página (null: nenhum). */
  readonly jeito: JeitoDeAnexar | null;
  readonly detalhe: string;
}

export interface ArquivoDoTeste {
  readonly arquivo: ArquivoDeTexto;
  /** O que se procura na página: o nome sem a extensão, que às vezes aparece separada do nome. */
  readonly procurar: string;
}

/** O arquivo de teste, com um sufixo único pra o nome não bater com nada que já esteja na página. */
export function arquivoDeTeste(sufixo: string): ArquivoDoTeste {
  if (!/^[a-z0-9]{4,12}$/.test(sufixo)) throw new Error(`sufixo inválido: ${JSON.stringify(sufixo)}`);
  const procurar = `anexo-${sufixo}`;
  return { arquivo: { nome: `${procurar}.txt`, conteudo: CONTEUDO_DO_TESTE }, procurar };
}

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function testarAnexo(
  alvo: AlvoDoTesteDeAnexo,
  teste: ArquivoDoTeste,
  relogio: Relogio,
  /** Recebe uma linha por coisa medida (vai pro log como `ANEXO <chat> ...`). */
  aoLinha: (linha: string) => void,
  opcoes: { readonly esperaMs?: number; readonly relogioDeLimite?: Relogio } = {},
): Promise<ResultadoDoAnexo> {
  const esperaMs = opcoes.esperaMs ?? ESPERA_DO_ANEXO_MS;
  const limite = opcoes.relogioDeLimite ?? relogio;
  const chamar = <T>(p: Promise<T>, rotulo: string): Promise<T> => comTempoLimite(p, limite, TEMPO_DA_CHAMADA_MS, rotulo);

  try {
    await chamar(alvo.abrirConversaNova(), 'abrir conversa nova');
    const inputs = await chamar(alvo.inputsDeArquivo(), 'inputs de arquivo');
    aoLinha(`inputs de arquivo: ${inputs.length === 0 ? 'nenhum' : inputs.join(' | ')}`);
    const antes = await chamar(alvo.olharAnexo(teste.procurar), 'olhar antes');
    if (antes.cadeias.length > 0) {
      return { jeito: null, detalhe: 'o nome do arquivo já estava na página antes de anexar; teste não vale' };
    }
    aoLinha(`caixa antes: ${antes.caixa === null ? 'não achada' : `${antes.caixa} caracteres`}`);
  } catch (e) {
    return { jeito: null, detalhe: `não deu pra começar: ${mensagemDe(e)}` };
  }

  for (const jeito of JEITOS_DE_ANEXAR) {
    try {
      const t = await chamar(alvo.tentarAnexar(jeito, teste.arquivo), `anexar (${jeito})`);
      aoLinha(`${jeito}: ${t.detalhe}`);
      if (!t.disparou) continue;
      const inicio = relogio.agora();
      for (;;) {
        const o = await chamar(alvo.olharAnexo(teste.procurar), `olhar (${jeito})`);
        const passou = relogio.agora() - inicio;
        const caixa = o.caixa === null ? 'caixa não achada' : `caixa com ${o.caixa} caracteres`;
        if (o.cadeias.length > 0) {
          aoLinha(`${jeito}: o nome apareceu em ${passou} ms; ${caixa}; onde: ${JSON.stringify(o.cadeias)}`);
          return { jeito, detalhe: `${jeito} fez o arquivo aparecer em ${passou} ms` };
        }
        if (passou >= esperaMs) {
          aoLinha(`${jeito}: o nome não apareceu em ${esperaMs} ms; ${caixa}`);
          break;
        }
        await relogio.esperar(PASSO_DO_OLHAR_MS);
      }
    } catch (e) {
      aoLinha(`${jeito}: erro (${mensagemDe(e)})`);
    }
  }
  return { jeito: null, detalhe: `nenhum dos ${JEITOS_DE_ANEXAR.length} jeitos fez o arquivo aparecer` };
}
