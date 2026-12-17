// Esconde, na tela do chat, o bloco do boletim que a IA escreve entre as marcas [[BOLETIM K7Q2]] e
// [[FIM K7Q2]] (formato em nucleo/marcas.ts). É só o que o Vitin vê: a janela continua lendo o bloco
// inteiro, porque o jeito de esconder não tira o texto do `innerText` (display:none e visibility:hidden
// tirariam, e aí a extração do boletim não acharia nada). O elemento fica com altura zero e transparente.
//
// Só some bloco com uma marca que a janela emitiu (`registrar`), como na extração: texto de IA é dado, e
// uma resposta não pode esconder pedaço dela mesma só por escrever marcas inventadas.
//
// O script roda no mundo isolado, que some a cada carga de documento: quem usa chama `instalar()` em cada
// `dom-ready`. Ele não mexe no HTML da página (a página é de React e reclama de nó estranho): só põe um
// atributo em elementos que já existem, e o resto é CSS (folha adotada, que a CSP da página não barra).
import { ALFABETO_MARCA, TAMANHO_MARCA } from '../nucleo/marcas';
import type { Pagina } from './pagina';
import type { LeituraDeMensagem } from './seletores';

const j = (v: unknown): string => JSON.stringify(v);

/** O que aparece no lugar do bloco, embaixo da mensagem. Vem de CSS (::after), então não entra no texto lido. */
export const AVISO_DO_BOLETIM_ESCONDIDO = 'Boletim guardado pela janela';

/**
 * O script que instala (ou atualiza) o esconderijo na página: uma expressão que devolve true. Roda de novo
 * sem problema: na segunda vez só troca os seletores e as marcas e confere as mensagens de novo.
 * Dentro do script a barra invertida vale como está (String.raw): regex literal com uma, texto com duas.
 */
export function scriptEsconderBoletim(seletoresDeMensagem: readonly string[], marcas: readonly string[]): string {
  return String.raw`(() => { /*esconder-boletim*/
    const seletor = ${j(seletoresDeMensagem.join(','))};
    const marcas = ${j(marcas.map((m) => m.toUpperCase()))};
    const AVISO = ${j(AVISO_DO_BOLETIM_ESCONDIDO)};
    const CHAVE = '__janelaEsconderBoletim';
    if (globalThis[CHAVE]) return globalThis[CHAVE].configurar(seletor, marcas);

    const ESCONDIDO = 'data-janela-boletim';
    const COM_BLOCO = 'data-janela-boletim-msg';
    const DESTAQUE = 'janela-boletim';
    const estado = { seletor: '', marcas: new Set(), faixas: new Map() };

    // Altura zero e transparente, sem tirar o elemento da tela por display: o innerText ainda enxerga o texto. Os pedaços de texto
    // que dividem o elemento com outro texto (sem elemento só deles) ficam com a cor transparente (destaque).
    const FOLHA = [
      '[' + ESCONDIDO + ']{max-height:0!important;overflow:hidden!important;margin:0!important;padding:0!important;border:0!important;opacity:0!important;font-size:0!important;line-height:0!important;pointer-events:none!important;user-select:none!important}',
      '[' + COM_BLOCO + ']::after{content:' + JSON.stringify(AVISO) + ';display:block;margin-top:6px;font:12px/1.4 system-ui,sans-serif;color:#8d8a94}',
      '::highlight(' + DESTAQUE + '){color:transparent;background-color:transparent;text-shadow:none}',
    ].join('\n');
    try {
      const folha = new CSSStyleSheet();
      folha.replaceSync(FOLHA);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, folha];
    } catch (e) {
      const estilo = document.createElement('style');
      estilo.textContent = FOLHA;
      (document.head || document.documentElement).appendChild(estilo);
    }

    const ABRE = /\[\[\s*BOLETIM\s+([A-Za-z0-9]{4})\s*\]\]/g;
    const destaques = () => (typeof Highlight === 'function' && globalThis.CSS && globalThis.CSS.highlights) || null;

    function faixasDoBloco(texto) {
      const faixas = [];
      let ate = 0;
      for (const m of texto.matchAll(ABRE)) {
        const marca = m[1].toUpperCase();
        if (!estado.marcas.has(marca) || m.index < ate) continue;
        const depoisDaAbertura = m.index + m[0].length;
        const fecha = new RegExp('\\[\\[\\s*FIM\\s+' + marca + '\\s*\\]\\]', 'i').exec(texto.slice(depoisDaAbertura));
        // Sem o fechamento a IA ainda está escrevendo o bloco: esconde até onde o texto chegou.
        const fim = fecha === null ? texto.length : depoisDaAbertura + fecha.index + fecha[0].length;
        faixas.push([m.index, fim]);
        ate = fim;
      }
      return faixas;
    }

    function textosDe(raiz) {
      const lista = [];
      let total = '';
      const andador = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
      for (let no = andador.nextNode(); no !== null; no = andador.nextNode()) {
        lista.push({ no, ini: total.length, fim: total.length + no.data.length });
        total += no.data;
      }
      return { lista, total };
    }

    function soTemTextoDentro(el, dentro) {
      const andador = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let no = andador.nextNode(); no !== null; no = andador.nextNode()) {
        if (no.data.trim() !== '' && !dentro.has(no)) return false;
      }
      return true;
    }

    function processar(msg) {
      for (const el of msg.querySelectorAll('[' + ESCONDIDO + ']')) el.removeAttribute(ESCONDIDO);
      msg.removeAttribute(COM_BLOCO);
      estado.faixas.delete(msg);
      if (estado.marcas.size === 0 || !(msg.textContent || '').includes('[[')) return;
      const { lista, total } = textosDe(msg);
      const faixas = faixasDoBloco(total);
      if (faixas.length === 0) return;

      // Texto que cai todo dentro de uma faixa (o resto do nó, se houver, é só espaço) e texto que só em parte.
      const dentro = new Set();
      const parciais = [];
      for (const t of lista) {
        for (const [ini, fim] of faixas) {
          if (t.fim <= ini || t.ini >= fim) continue;
          const de = Math.max(ini, t.ini) - t.ini;
          const ate = Math.min(fim, t.fim) - t.ini;
          if (t.no.data.slice(0, de).trim() === '' && t.no.data.slice(ate).trim() === '') dentro.add(t.no);
          else parciais.push([t.no, de, ate]);
        }
      }
      // Sobe até o maior elemento que só tem texto do bloco; nunca a própria mensagem.
      const ranges = [];
      for (const no of dentro) {
        let el = no.parentElement;
        if (el === null || el === msg || !soTemTextoDentro(el, dentro)) {
          parciais.push([no, 0, no.data.length]);
          continue;
        }
        while (el.parentElement !== null && el.parentElement !== msg && soTemTextoDentro(el.parentElement, dentro)) {
          el = el.parentElement;
        }
        el.setAttribute(ESCONDIDO, '');
      }
      if (destaques() !== null) {
        for (const [no, de, ate] of parciais) {
          const r = document.createRange();
          r.setStart(no, de);
          r.setEnd(no, ate);
          ranges.push(r);
        }
        estado.faixas.set(msg, ranges);
      }
      msg.setAttribute(COM_BLOCO, '');
    }

    function atualizarDestaque() {
      const registro = destaques();
      if (registro === null) return;
      const todos = [];
      for (const [msg, ranges] of estado.faixas) {
        if (!msg.isConnected) estado.faixas.delete(msg);
        else todos.push(...ranges);
      }
      if (todos.length === 0) registro.delete(DESTAQUE);
      else registro.set(DESTAQUE, new Highlight(...todos));
    }

    function mensagensDe(registros) {
      const achadas = new Set();
      const achar = (no) => {
        const el = no.nodeType === 1 ? no : no.parentElement;
        const msg = el === null ? null : el.closest(estado.seletor);
        if (msg !== null) achadas.add(msg);
      };
      for (const r of registros) {
        achar(r.target);
        for (const no of r.addedNodes) {
          achar(no);
          if (no.nodeType === 1) for (const msg of no.querySelectorAll(estado.seletor)) achadas.add(msg);
        }
      }
      return achadas;
    }

    // Roda no fim do lote de mudanças e antes de a página pintar, então o bloco não pisca enquanto a IA escreve.
    new MutationObserver((registros) => {
      if (estado.marcas.size === 0 && estado.faixas.size === 0) return;
      for (const msg of mensagensDe(registros)) processar(msg);
      atualizarDestaque();
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

    function configurar(novoSeletor, novasMarcas) {
      estado.seletor = novoSeletor;
      estado.marcas = new Set(novasMarcas);
      for (const msg of document.querySelectorAll(estado.seletor)) processar(msg);
      atualizarDestaque();
      return true;
    }
    globalThis[CHAVE] = { configurar };
    return configurar(seletor, marcas);
  })()`;
}

const MARCA_VALIDA = new RegExp(`^[${ALFABETO_MARCA}]{${TAMANHO_MARCA}}$`);

/**
 * Esconde o bloco do boletim numa página de chat. Guarda as marcas emitidas (o mundo isolado esquece a cada
 * carga de página) e as manda de novo em `instalar()`. Quem emite o pedido de boletim chama `registrar(marca)`
 * antes de a IA responder; quem cuida da página chama `instalar()` a cada `dom-ready`.
 */
export class EscondedorDeBoletim {
  private readonly marcas = new Set<string>();
  private readonly seletores: readonly string[];

  constructor(
    private readonly pagina: Pagina,
    respostas: readonly LeituraDeMensagem[],
  ) {
    this.seletores = [...new Set(respostas.map((l) => l.mensagem))];
  }

  /** Marca emitida pela janela pra um pedido de boletim. Marca fora do formato é erro de quem chamou. */
  async registrar(marca: string): Promise<void> {
    const m = marca.toUpperCase();
    if (!MARCA_VALIDA.test(m)) throw new Error(`marca de boletim fora do formato: ${marca}`);
    this.marcas.add(m);
    await this.instalar();
  }

  /** (Re)instala na página de agora, com todas as marcas já registradas. Sem marca, só deixa pronto. */
  async instalar(): Promise<void> {
    await this.pagina.executar(scriptEsconderBoletim(this.seletores, [...this.marcas]));
  }
}
