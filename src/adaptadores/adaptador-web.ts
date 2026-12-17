import type { Adaptador, ArquivoDeTexto, IaId, MensagemDaConversa, Relogio, Saude } from '../nucleo/tipos';
import type { Pagina } from './pagina';
import { SITES_WEB, seletoresDeResposta, type SiteWeb } from './seletores';
import {
  scriptAcharCaixa,
  scriptAnexar,
  scriptBotoesPertoDaCaixa,
  scriptBotaoDoModelo,
  scriptCandidatosDeModelo,
  scriptOpcoesDeModelo,
  scriptOpcoesDoMenu,
  scriptColherConversa,
  scriptContarElementos,
  scriptEstaGerando,
  scriptFocarCaixa,
  scriptInputsDeArquivo,
  scriptLerUltimaMensagem,
  scriptLimparCaixa,
  scriptOlharAnexo,
  scriptRaioX,
  scriptOpcoesDeForca,
  type JeitoDeAnexar,
  type ResumoDaColheita,
} from './scripts';

export const ESPERA_CAIXA_MS = 20_000;
/** Quanto esperar o arquivo aparecer depois de anexar (no teste logado de 09/11 levou de 0,3 a 0,6 s). */
export const ESPERA_ANEXO_MS = 10_000;
/** Até quanto a leitura da conversa inteira pode rolar a página (conversa longa demora). */
export const LIMITE_DA_COLHEITA_MS = 90_000;
const PASSO_ESPERA_MS = 250;
// Tecla (sendInputEvent) e texto (insertText) chegam na página por caminhos diferentes e podem
// se cruzar; esta pausa deixa a tecla chegar antes do texto seguinte.
export const PAUSA_TECLA_MS = 40;

const relogioReal: Relogio = {
  agora: () => Date.now(),
  esperar: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

type Operacao =
  'abrirConversaNova' | 'escrever' | 'enviar' | 'lerUltimaResposta' | 'estaGerando' | 'lerUltimaPergunta' | 'anexar';

/** Erro de elemento: carrega o nome do elemento que falhou ('caixa', 'resposta', 'parar'...). */
export class ErroElemento extends Error {
  constructor(
    readonly elemento: string,
    readonly site: IaId,
    detalhe: string,
  ) {
    super(`${elemento} (${site}): ${detalhe}`);
    this.name = 'ErroElemento';
  }
}

export interface Diagnostico {
  /** Seletor de caixa que achou (null = nenhum). */
  readonly caixa: string | null;
  /** Quantos elementos cada candidato de cada grupo acha. */
  readonly contagens: Readonly<Record<'caixa' | 'parar' | 'resposta', Readonly<Record<string, number>>>>;
}

export interface TentativaDeAnexo {
  /** O evento chegou a ser disparado (false: faltou a caixa ou um input de arquivo que aceite .txt). */
  readonly disparou: boolean;
  readonly detalhe: string;
}

export interface OlharDoAnexo {
  /** Onde o texto procurado aparece: a cadeia de pais de cada lugar, só estrutura. */
  readonly cadeias: readonly (readonly string[])[];
  /** Quantos caracteres a caixa tem (null: caixa não achada). */
  readonly caixa: number | null;
}

/** As medições do teste do anexo: tentar anexar sem enviar e olhar se o arquivo apareceu. */
export interface MedidorDeAnexo {
  tentarAnexar(jeito: JeitoDeAnexar, arquivo: ArquivoDeTexto): Promise<TentativaDeAnexo>;
  olharAnexo(procurar: string): Promise<OlharDoAnexo>;
  /** Os inputs de arquivo da página, descritos, com o que cada um aceita. */
  inputsDeArquivo(): Promise<readonly string[]>;
}

/** O adaptador de um site: as operações do núcleo e as medições do teste logado. */
export interface AdaptadorDoSite extends Adaptador, MedidorDeAnexo {
  /** Estrutura da página (nunca o texto), pra achar seletor medindo em vez de chutar. */
  raioX(procurar: string): Promise<unknown>;
  /** Os botões visíveis perto da caixa, descritos; null se não achou a caixa. */
  botoesPertoDaCaixa(): Promise<readonly string[] | null>;
  /** O resumo da última leitura da conversa inteira (só estrutura e contagens, pro log); null antes da primeira. */
  ultimaColheita(): ResumoDaColheita | null;
  /** Medição: abre o seletor de modelo (clique de verdade), lê as opções e fecha com Esc. Nunca envia. */
  medirSeletorDeModelo(): Promise<MedidaDoSeletorDeModelo>;
  /** Abre o seletor de modelo, lê as opções e fecha. Nunca envia. */
  lerModelos(): Promise<ModelosDoChat>;
  /**
   * Abre o seletor e escolhe a opção com esse nome. Confirma pelo botão do seletor ou, quando o botão não diz o
   * modelo (o do ChatGPT é sempre "Select ChatGPT model"), abrindo de novo e vendo qual opção ficou marcada.
   */
  escolherModelo(nome: string): Promise<ModeloEscolhido>;
  /** Ajusta e confirma o nível de raciocínio no Gemini. */
  escolherForca(nome: string): Promise<ForcaEscolhida>;
}

export interface ModelosDoChat {
  /** O que o botão do seletor mostra agora (ex.: "Modelo: Opus 5.5 Alto"). */
  readonly botao: string;
  /** A opção marcada no menu, quando o site marca; senão null. */
  readonly atual: string | null;
  readonly opcoes: readonly string[];
}

export interface ModeloEscolhido {
  /** O que o botão do seletor mostra depois. */
  readonly botao: string;
  /** A troca foi conferida (pelo botão ou pela opção marcada). */
  readonly confirmado: boolean;
}

export interface ForcaEscolhida {
  /** O que o seletor de modelo mostrava após a tentativa. */
  readonly botao: string;
  /** O nível solicitado apareceu marcado quando a janela reabriu o seletor. */
  readonly confirmado: boolean;
}

interface OpcaoDeModelo {
  readonly rotulo: string;
  readonly marcada: boolean;
  readonly centro: { readonly x: number; readonly y: number };
}

interface OpcaoDeForca {
  readonly rotulo: string;
  readonly marcada: boolean;
  readonly centro: { readonly x: number; readonly y: number };
}

interface ControlesDeForca {
  readonly niveis: readonly OpcaoDeForca[];
  readonly acionadores: readonly OpcaoDeForca[];
}

type NivelDeRaciocinio = 'baixo' | 'medio' | 'alto';

function nivelDeRaciocinio(nome: string): NivelDeRaciocinio | null {
  const normalizado = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const palavras = normalizado.match(/[a-z0-9]+/g) ?? [];
  const niveis = new Set<NivelDeRaciocinio>();
  for (const palavra of palavras) {
    if (palavra === 'low' || palavra === 'baixo' || palavra === 'baixa') niveis.add('baixo');
    if (palavra === 'medium' || palavra === 'medio' || palavra === 'media') niveis.add('medio');
    if (palavra === 'high' || palavra === 'alto' || palavra === 'alta') niveis.add('alto');
  }
  return niveis.size === 1 ? ([...niveis][0] ?? null) : null;
}

export interface MedidaDoSeletorDeModelo {
  /** Os botões que parecem o seletor de modelo, descritos com o rótulo. */
  readonly candidatos: readonly string[];
  /** O que foi clicado (o primeiro que abre menu), ou null se nenhum abre. */
  readonly clicado: string | null;
  /** As opções que o menu mostrou. */
  readonly opcoes: readonly string[];
  /** O menu fechou com o Esc (null se nada foi aberto). */
  readonly fechou: boolean | null;
}

export class AdaptadorWeb implements AdaptadorDoSite {
  readonly ia: IaId;
  private readonly site: SiteWeb;
  // Operação -> elemento que falhou. Só sai quando a MESMA operação dá certo de novo.
  private readonly falhas = new Map<Operacao, string>();
  private colheita: ResumoDaColheita | null = null;

  constructor(
    ia: IaId,
    private readonly pagina: Pagina,
    private readonly relogio: Relogio = relogioReal,
  ) {
    this.ia = ia;
    this.site = SITES_WEB[ia];
  }

  async abrirConversaNova(): Promise<void> {
    await this.registrar('abrirConversaNova', 'pagina', async () => {
      await this.pagina.navegar(this.site.urlConversaNova);
      const inicio = this.relogio.agora();
      for (;;) {
        if (await this.acharCaixa()) return;
        if (this.relogio.agora() - inicio >= ESPERA_CAIXA_MS) {
          throw new ErroElemento('caixa', this.ia, 'não apareceu depois de abrir a conversa nova');
        }
        await this.relogio.esperar(PASSO_ESPERA_MS);
      }
    });
  }

  async escrever(texto: string): Promise<void> {
    await this.registrar('escrever', 'caixa', async () => {
      const seletor = await this.focarCaixa();
      // A fila do núcleo pode tentar de novo depois de uma falha: sem limpar, o texto dobraria.
      const vazia = await this.pagina.executar(scriptLimparCaixa(seletor));
      if (vazia !== true) throw new ErroElemento('caixa', this.ia, 'não consegui limpar o que já estava escrito');
      const linhas = texto.replace(/\r\n?/g, '\n').split('\n');
      for (const [i, linha] of linhas.entries()) {
        if (i > 0) {
          await this.pagina.teclar('Enter', ['shift']); // nova linha sem enviar
          await this.relogio.esperar(PAUSA_TECLA_MS);
        }
        if (linha !== '') await this.pagina.inserirTexto(linha);
      }
    });
  }

  async enviar(): Promise<void> {
    await this.registrar('enviar', 'caixa', async () => {
      await this.focarCaixa();
      await this.pagina.teclar('Enter');
    });
  }

  async lerUltimaResposta(): Promise<string | null> {
    return this.registrar('lerUltimaResposta', 'resposta', async () => {
      const r = await this.pagina.executar(scriptLerUltimaMensagem(this.site.resposta));
      if (r === null) return null;
      if (typeof r !== 'string') throw new ErroElemento('resposta', this.ia, 'o script devolveu algo que não é texto');
      return r;
    });
  }

  async estaGerando(): Promise<boolean> {
    return this.registrar('estaGerando', 'parar', async () => {
      const r = await this.pagina.executar(scriptEstaGerando(this.site.parar));
      if (typeof r !== 'boolean') throw new ErroElemento('parar', this.ia, 'o script devolveu algo que não é sim/não');
      return r;
    });
  }

  async checarSaude(): Promise<Saude> {
    const faltando = new Set<string>(this.falhas.values());
    if (this.caiuNoLogin()) faltando.add('login');
    else {
      try {
        if (!(await this.acharCaixa())) faltando.add('caixa');
      } catch {
        faltando.add('caixa');
      }
    }
    return faltando.size === 0 ? { ok: true } : { ok: false, faltando: [...faltando] };
  }

  /** Pro teste logado: o que cada candidato de seletor acha agora na página. */
  async diagnosticar(): Promise<Diagnostico> {
    const contar = async (lista: readonly string[]): Promise<Record<string, number>> =>
      (await this.pagina.executar(scriptContarElementos(lista))) as Record<string, number>;
    return {
      caixa: await this.acharCaixa(),
      contagens: {
        caixa: await contar(this.site.caixa),
        parar: await contar(this.site.parar),
        resposta: await contar(seletoresDeResposta(this.site.resposta)),
      },
    };
  }

  // As duas medições ficam fora do registrar: diagnóstico que falha não acende o semáforo.
  raioX(procurar: string): Promise<unknown> {
    const { caixa, parar } = this.site;
    return this.pagina.executar(
      scriptRaioX({ procurar, caixa, parar, resposta: seletoresDeResposta(this.site.resposta) }),
    );
  }

  async botoesPertoDaCaixa(): Promise<readonly string[] | null> {
    const r = await this.pagina.executar(scriptBotoesPertoDaCaixa(this.site.caixa));
    return Array.isArray(r) ? r.map(String) : null;
  }

  async lerUltimaPergunta(): Promise<string | null> {
    return this.registrar('lerUltimaPergunta', 'pergunta', async () => {
      const r = await this.pagina.executar(scriptLerUltimaMensagem(this.site.pergunta));
      if (r === null) return null;
      if (typeof r !== 'string') throw new ErroElemento('pergunta', this.ia, 'o script devolveu algo que não é texto');
      return r;
    });
  }

  /** Anexa do jeito medido pro site e só dá certo quando o nome do arquivo aparece na página. Nunca envia. */
  async anexar(arquivo: ArquivoDeTexto): Promise<void> {
    await this.registrar('anexar', 'anexo', async () => {
      const procurar = arquivo.nome.replace(/\.[^.]+$/, '');
      if (procurar.length < 6)
        throw new ErroElemento('anexo', this.ia, `nome curto demais pra conferir: ${JSON.stringify(arquivo.nome)}`);
      if ((await this.olharAnexo(procurar)).cadeias.length > 0) {
        throw new ErroElemento(
          'anexo',
          this.ia,
          `já tem um "${procurar}" na página; não dá pra conferir se este apareceu`,
        );
      }
      const t = await this.tentarAnexar(this.site.anexar, arquivo);
      if (!t.disparou) throw new ErroElemento('anexo', this.ia, t.detalhe);
      const inicio = this.relogio.agora();
      for (;;) {
        if ((await this.olharAnexo(procurar)).cadeias.length > 0) return;
        if (this.relogio.agora() - inicio >= ESPERA_ANEXO_MS) {
          throw new ErroElemento(
            'anexo',
            this.ia,
            `o arquivo não apareceu na caixa em ${ESPERA_ANEXO_MS / 1000} s (${t.detalhe})`,
          );
        }
        await this.relogio.esperar(PASSO_ESPERA_MS);
      }
    });
  }

  // Fora do registrar: é uma ação que o Vitin pede de vez em quando; se falhar, o aviso diz por quê, e a
  // luz do semáforo não fica vermelha por causa dela.
  async lerConversa(): Promise<readonly MensagemDaConversa[]> {
    const r = (await this.pagina.executar(
      scriptColherConversa({
        pergunta: this.site.pergunta,
        resposta: this.site.resposta,
        somenteContar: false,
        limiteMs: LIMITE_DA_COLHEITA_MS,
      }),
    )) as { resumo?: ResumoDaColheita; mensagens?: unknown } | null;
    if (r === null || typeof r !== 'object' || r.resumo === undefined || !Array.isArray(r.mensagens)) {
      throw new ErroElemento('conversa', this.ia, 'o script de ler a conversa devolveu algo inesperado');
    }
    this.colheita = r.resumo;
    const ehMensagem = (m: unknown): m is MensagemDaConversa => {
      const o = m as Partial<MensagemDaConversa> | null;
      return (
        o !== null &&
        typeof o === 'object' &&
        (o.autor === 'usuario' || o.autor === 'ia') &&
        typeof o.texto === 'string'
      );
    };
    return r.mensagens.filter(ehMensagem).map((m) => ({ autor: m.autor, texto: m.texto }));
  }

  ultimaColheita(): ResumoDaColheita | null {
    return this.colheita;
  }

  conversaAtual(): string | null {
    try {
      const m = new RegExp(this.site.conversaNoEndereco).exec(new URL(this.pagina.url()).pathname);
      return m?.[1] ?? null;
    } catch {
      return null; // página ainda em branco
    }
  }

  async lerModelos(): Promise<ModelosDoChat> {
    const botao = await this.abrirSeletorDeModelo();
    const opcoes = await this.opcoesDeModelo();
    await this.fecharMenu();
    if (opcoes.length === 0) throw new ErroElemento('modelo', this.ia, 'o seletor abriu, mas não achei as opções');
    return { botao, atual: opcoes.find((o) => o.marcada)?.rotulo ?? null, opcoes: opcoes.map((o) => o.rotulo) };
  }

  async escolherModelo(nome: string): Promise<ModeloEscolhido> {
    await this.abrirSeletorDeModelo();
    const opcoes = await this.opcoesDeModelo();
    const alvo = opcoes.find((o) => o.rotulo === nome) ?? opcoes.find((o) => o.rotulo.startsWith(nome));
    if (alvo === undefined) {
      await this.fecharMenu();
      throw new ErroElemento('modelo', this.ia, `não achei "${nome}" no seletor de modelo`);
    }
    await this.pagina.clicar(alvo.centro.x, alvo.centro.y);
    await this.relogio.esperar(800);
    await this.fecharMenu(); // alguns menus continuam abertos depois de escolher
    const botao = (await this.botaoDoModelo())?.rotulo ?? '';
    if (botao.includes(alvo.rotulo)) return { botao, confirmado: true };
    // O botão não diz o modelo: abre de novo e confere qual opção ficou marcada.
    const lido = await this.lerModelos();
    return { botao, confirmado: lido.atual === alvo.rotulo };
  }

  async escolherForca(nome: string): Promise<ForcaEscolhida> {
    if (this.ia !== 'gemini')
      throw new ErroElemento('força', this.ia, 'a janela só ajusta o nível de raciocínio do Gemini');
    const nivel = nivelDeRaciocinio(nome);
    if (nivel === null) throw new ErroElemento('força', this.ia, `não reconheci o nível "${nome}"`);

    await this.abrirSeletorDeModelo();
    try {
      let opcoes = await this.abrirOpcoesDeForca(nivel);
      let alvo = opcoes.find((o) => nivelDeRaciocinio(o.rotulo) === nivel);
      if (alvo === undefined)
        throw new ErroElemento('força', this.ia, `não achei o nível "${nome}" no seletor de raciocínio`);
      if (!alvo.marcada) {
        await this.pagina.clicar(alvo.centro.x, alvo.centro.y);
        await this.relogio.esperar(800);
      }
      await this.fecharMenuDeForca();

      await this.abrirSeletorDeModelo();
      opcoes = await this.abrirOpcoesDeForca(nivel);
      alvo = opcoes.find((o) => nivelDeRaciocinio(o.rotulo) === nivel && o.marcada);
      await this.fecharMenuDeForca();
      const botao = (await this.botaoDoModelo())?.rotulo ?? '';
      return { botao, confirmado: alvo !== undefined };
    } catch (e) {
      await this.fecharMenuDeForca();
      throw e;
    }
  }

  private async botaoDoModelo(): Promise<{ rotulo: string; centro: { x: number; y: number } } | null> {
    const b = (await this.pagina.executar(scriptBotaoDoModelo(this.site.seletorDeModelo))) as {
      rotulo?: unknown;
      centro?: { x?: unknown; y?: unknown };
    } | null;
    if (typeof b?.rotulo !== 'string' || typeof b.centro?.x !== 'number' || typeof b.centro.y !== 'number') return null;
    return { rotulo: b.rotulo, centro: { x: b.centro.x, y: b.centro.y } };
  }

  /** Abre o seletor com um clique de verdade e devolve o que o botão mostrava. */
  private async abrirSeletorDeModelo(): Promise<string> {
    const b = await this.botaoDoModelo();
    if (b === null) throw new ErroElemento('modelo', this.ia, 'não achei o seletor de modelo');
    await this.pagina.clicar(b.centro.x, b.centro.y);
    await this.relogio.esperar(800);
    return b.rotulo;
  }

  private async opcoesDeModelo(): Promise<OpcaoDeModelo[]> {
    const r = await this.pagina.executar(scriptOpcoesDeModelo());
    if (!Array.isArray(r)) return [];
    return r.flatMap((o: unknown) => {
      const x = o as Partial<OpcaoDeModelo> | null;
      return typeof x?.rotulo === 'string' && typeof x.centro?.x === 'number' && typeof x.centro.y === 'number'
        ? [{ rotulo: x.rotulo, marcada: x.marcada === true, centro: { x: x.centro.x, y: x.centro.y } }]
        : [];
    });
  }

  private async controlesDeForca(): Promise<ControlesDeForca> {
    const r = (await this.pagina.executar(scriptOpcoesDeForca())) as {
      niveis?: unknown;
      acionadores?: unknown;
    } | null;
    const ler = (bruto: unknown): OpcaoDeForca[] => {
      if (!Array.isArray(bruto)) return [];
      return bruto.flatMap((o: unknown) => {
        const x = o as Partial<OpcaoDeForca> | null;
        return typeof x?.rotulo === 'string' && typeof x.centro?.x === 'number' && typeof x.centro.y === 'number'
          ? [{ rotulo: x.rotulo, marcada: x.marcada === true, centro: { x: x.centro.x, y: x.centro.y } }]
          : [];
      });
    };
    return { niveis: ler(r?.niveis), acionadores: ler(r?.acionadores) };
  }

  private async abrirOpcoesDeForca(nivel: NivelDeRaciocinio): Promise<readonly OpcaoDeForca[]> {
    let controles = await this.controlesDeForca();
    if (controles.niveis.some((o) => nivelDeRaciocinio(o.rotulo) === nivel)) return controles.niveis;
    if (controles.acionadores.length !== 1) return controles.niveis;
    const acionador = controles.acionadores[0];
    if (acionador === undefined) return controles.niveis;
    await this.pagina.clicar(acionador.centro.x, acionador.centro.y);
    await this.relogio.esperar(300);
    controles = await this.controlesDeForca();
    return controles.niveis;
  }

  private async fecharMenuDeForca(): Promise<void> {
    await this.pagina.teclar('Escape');
    await this.relogio.esperar(300);
  }

  /** Fecha o menu se ele ainda estiver aberto (Esc). */
  private async fecharMenu(): Promise<void> {
    if ((await this.opcoesDeModelo()).length === 0) return;
    await this.pagina.teclar('Escape');
    await this.relogio.esperar(300);
  }

  async medirSeletorDeModelo(): Promise<MedidaDoSeletorDeModelo> {
    const lista = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
    const r = (await this.pagina.executar(scriptCandidatosDeModelo())) as {
      candidatos?: unknown;
      alvo?: unknown;
      centro?: { x?: unknown; y?: unknown } | null;
    } | null;
    const candidatos = lista(r?.candidatos);
    const centro = r?.centro;
    if (typeof r?.alvo !== 'string' || typeof centro?.x !== 'number' || typeof centro.y !== 'number') {
      return { candidatos, clicado: null, opcoes: [], fechou: null };
    }
    await this.pagina.clicar(centro.x, centro.y);
    await this.relogio.esperar(800);
    const opcoes = lista(await this.pagina.executar(scriptOpcoesDoMenu()));
    await this.pagina.teclar('Escape');
    await this.relogio.esperar(400);
    const aindaAberto = lista(await this.pagina.executar(scriptOpcoesDoMenu())).length > 0;
    return { candidatos, clicado: r.alvo, opcoes, fechou: !aindaAberto };
  }

  // O teste do anexo também fica fora do registrar: é medição, não operação do núcleo.
  async tentarAnexar(jeito: JeitoDeAnexar, arquivo: ArquivoDeTexto): Promise<TentativaDeAnexo> {
    const r = (await this.pagina.executar(
      scriptAnexar(this.site.caixa, jeito, arquivo),
    )) as Partial<TentativaDeAnexo> | null;
    if (typeof r?.disparou !== 'boolean' || typeof r.detalhe !== 'string') {
      throw new ErroElemento('anexo', this.ia, 'o script de anexar devolveu algo inesperado');
    }
    return { disparou: r.disparou, detalhe: r.detalhe };
  }

  async olharAnexo(procurar: string): Promise<OlharDoAnexo> {
    const r = (await this.pagina.executar(scriptOlharAnexo(this.site.caixa, procurar))) as Partial<OlharDoAnexo> | null;
    if (!Array.isArray(r?.cadeias) || (r.caixa !== null && typeof r.caixa !== 'number')) {
      throw new ErroElemento('anexo', this.ia, 'o script de olhar o anexo devolveu algo inesperado');
    }
    return { cadeias: r.cadeias.map((c) => (Array.isArray(c) ? c.map(String) : [])), caixa: r.caixa ?? null };
  }

  async inputsDeArquivo(): Promise<readonly string[]> {
    const r = await this.pagina.executar(scriptInputsDeArquivo());
    return Array.isArray(r) ? r.map(String) : [];
  }

  private caiuNoLogin(): boolean {
    let u: URL;
    try {
      u = new URL(this.pagina.url());
    } catch {
      return false; // página ainda em branco: não é login
    }
    const hostCerto = u.hostname === this.site.host || u.hostname.endsWith(`.${this.site.host}`);
    if (!hostCerto) return true;
    return this.site.caminhosDeLogin.some((c) => u.pathname.startsWith(c));
  }

  private async acharCaixa(): Promise<string | null> {
    const r = await this.pagina.executar(scriptAcharCaixa(this.site.caixa));
    return typeof r === 'string' ? r : null;
  }

  private async focarCaixa(): Promise<string> {
    const r = await this.pagina.executar(scriptFocarCaixa(this.site.caixa));
    if (typeof r !== 'string') throw new ErroElemento('caixa', this.ia, 'não achei a caixa de texto');
    return r;
  }

  private async registrar<T>(op: Operacao, elementoPadrao: string, fazer: () => Promise<T>): Promise<T> {
    try {
      const r = await fazer();
      this.falhas.delete(op);
      return r;
    } catch (e) {
      const elemento = e instanceof ErroElemento ? e.elemento : elementoPadrao;
      this.falhas.set(op, elemento);
      throw e;
    }
  }
}
