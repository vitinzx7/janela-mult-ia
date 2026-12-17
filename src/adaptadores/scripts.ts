// Scripts que rodam DENTRO da página (mundo isolado). Cada um é uma expressão autocontida:
// os argumentos entram por JSON.stringify, nunca por concatenação de texto cru.
// Cuidado: dentro da crase, barra invertida some ("\s" vira "s"). Regex do script leva barra dobrada: \\s, \\w.

import type { ArquivoDeTexto } from '../nucleo/tipos';
import type { LeituraDeMensagem } from './seletores';

const j = (v: unknown): string => JSON.stringify(v);

const VISIVEL = `const visivel = (el) => el.getClientRects().length > 0;`;

/** Acha a primeira caixa visível entre os candidatos e devolve o seletor que achou (ou null). Não foca. */
export function scriptAcharCaixa(candidatos: readonly string[]): string {
  return `(() => {
    ${VISIVEL}
    for (const s of ${j(candidatos)}) {
      const el = document.querySelector(s);
      if (el && visivel(el)) return s;
    }
    return null;
  })()`;
}

/** Foca a caixa e devolve o seletor que achou (ou null). */
export function scriptFocarCaixa(candidatos: readonly string[]): string {
  return `(() => {
    ${VISIVEL}
    for (const s of ${j(candidatos)}) {
      const el = document.querySelector(s);
      if (el && visivel(el)) { el.focus(); return s; }
    }
    return null;
  })()`;
}

/** Apaga tudo da caixa (por edição, que o editor da página entende) e devolve true se ficou vazia. */
export function scriptLimparCaixa(seletor: string): string {
  return `(() => {
    const el = document.querySelector(${j(seletor)});
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.select();
    else document.execCommand('selectAll');
    document.execCommand('delete');
    const texto = ('value' in el ? el.value : el.innerText) || '';
    return texto.trim() === '';
  })()`;
}

/**
 * Texto da última mensagem (sem espaços nas pontas), ou null se não há nenhuma. Serve pra resposta e
 * pra pergunta. Vale o primeiro candidato que acha alguma mensagem. Dentro da última, junta só os
 * blocos de conteúdo (bloco dentro de bloco conta uma vez); mensagem ainda sem bloco, com a IA só
 * raciocinando, é null.
 */
export function scriptLerUltimaMensagem(leituras: readonly LeituraDeMensagem[]): string {
  return `(() => { /*ler*/
    for (const l of ${j(leituras)}) {
      const mensagens = document.querySelectorAll(l.mensagem);
      if (mensagens.length === 0) continue;
      const ultima = mensagens[mensagens.length - 1];
      let texto = '';
      if (l.conteudo === undefined) texto = ultima.innerText || '';
      else {
        const blocos = [...ultima.querySelectorAll(l.conteudo)];
        texto = blocos
          .filter((b) => !blocos.some((outro) => outro !== b && outro.contains(b)))
          .map((b) => (b.innerText || '').trim())
          .filter((t) => t !== '')
          .join(l.juntar ?? '\\n\\n');
      }
      texto = texto.trim();
      return texto === '' ? null : texto;
    }
    return null;
  })()`;
}

/** true se algum candidato de "parar" está visível. */
export function scriptEstaGerando(candidatos: readonly string[]): string {
  return `(() => {
    ${VISIVEL}
    for (const s of ${j(candidatos)}) {
      for (const el of document.querySelectorAll(s)) if (visivel(el)) return true;
    }
    return false;
  })()`;
}

/** Quantos elementos cada candidato acha (pro diagnóstico no teste logado). */
export function scriptContarElementos(candidatos: readonly string[]): string {
  return `(() => {
    const r = {};
    for (const s of ${j(candidatos)}) r[s] = document.querySelectorAll(s).length;
    return r;
  })()`;
}

// ---------- raio-x do teste logado ----------
// Serve pra achar seletor medindo a página de verdade, em vez de chutar. Devolve só estrutura: tag, id
// e classes, nomes dos data-*, valor só de atributo estrutural da lista abaixo e tamanho do texto.
// Texto mesmo, só o rótulo dos botões perto da caixa (é onde aparece o de parar), e nunca com @.

/** Define `descrever(el)` e `rotulo(el)`. Exportado pro teste conferir a trava de privacidade. */
export const DESCREVER_ELEMENTO = `const IDENT = /^[\\w:.-]{1,40}$/;
    const COM_VALOR = new Set(['role', 'data-testid', 'data-test-id', 'data-message-author-role', 'data-turn', 'data-is-streaming', 'data-state', 'aria-busy', 'aria-live', 'aria-hidden']);
    const descrever = (el) => {
      let d = el.tagName.toLowerCase();
      if (el.id && IDENT.test(el.id)) d += '#' + el.id;
      for (const a of el.attributes) {
        if (COM_VALOR.has(a.name)) d += IDENT.test(a.value) ? '[' + a.name + '=' + a.value + ']' : '[' + a.name + ']';
        else if (a.name.startsWith('data-')) d += '[' + a.name + ']';
      }
      const classes = [...el.classList].slice(0, 6).map((c) => c.slice(0, 40));
      return classes.length > 0 ? d + '.' + classes.join('.') : d;
    };
    // Diz de onde veio cada rótulo (aria-label, title ou, sem os dois, o texto), pra o seletor sair certo.
    const rotulo = (el) => {
      // Espaço em branco vira um espaço só: rótulo com quebra de linha não forja linha no log.
      const limpo = (v) => (v || '').replace(/\\s+/g, ' ').trim();
      const fontes = [['aria-label', limpo(el.getAttribute('aria-label'))], ['title', limpo(el.getAttribute('title'))]].filter(([, v]) => v !== '');
      if (fontes.length === 0) fontes.push(['texto', limpo((el.innerText || '').slice(0, 24))]);
      return fontes
        .filter(([, v]) => v !== '')
        .map(([de, v]) => ' ' + de + '="' + (v.includes('@') ? '(omitido: tinha arroba)' : v.slice(0, 40)) + '"')
        .join('');
    };`;

// Tamanho do texto do elemento e se ele está escondido (sem caixa na tela, ou por CSS).
const TAMANHO = `const tamanho = (el) => {
      const css = getComputedStyle(el);
      const oculto = el.getClientRects().length === 0 ? ',oculto' : css.visibility === 'hidden' || css.opacity === '0' ? ',oculto-por-css' : '';
      return '{' + (el.innerText || '').length + oculto + '}';
    };`;

/**
 * Os botões visíveis perto da caixa, descritos (ou null sem caixa). Sobe da caixa até um form ou até
 * achar 3 botões; durante a geração o de parar aparece aqui, então a lista ao longo do tempo mostra qual é.
 */
export function scriptBotoesPertoDaCaixa(candidatosCaixa: readonly string[]): string {
  return `(() => { /*botoes*/
    ${VISIVEL}
    ${DESCREVER_ELEMENTO}
    ${TAMANHO}
    let caixa = null;
    for (const s of ${j(candidatosCaixa)}) {
      const el = document.querySelector(s);
      if (el && visivel(el)) { caixa = el; break; }
    }
    if (!caixa) return null;
    const botoes = (area) => [...area.querySelectorAll('button, [role="button"]')].filter(visivel);
    let area = caixa.parentElement ?? document.body;
    for (let nivel = 0; nivel < 10 && area !== document.body && area.tagName !== 'FORM' && botoes(area).length < 3; nivel++) {
      area = area.parentElement ?? document.body;
    }
    return botoes(area).slice(0, 25).map((b) => descrever(b) + tamanho(b) + rotulo(b));
  })()`;
}

/**
 * Raio-x da página: quantos elementos cada candidato acha, o esboço (4 níveis) da última resposta de cada
 * candidato de resposta e onde o texto procurado aparece (a cadeia de pais de cada lugar, de dentro pra fora).
 */
export function scriptRaioX(p: {
  readonly procurar: string;
  readonly caixa: readonly string[];
  readonly parar: readonly string[];
  readonly resposta: readonly string[];
}): string {
  return `(() => { /*raio-x*/
    ${VISIVEL}
    ${DESCREVER_ELEMENTO}
    ${TAMANHO}
    const contar = (lista) => {
      const r = {};
      for (const s of lista) {
        const achados = [...document.querySelectorAll(s)];
        r[s] = achados.length + ' (' + achados.filter(visivel).length + ' visíveis)';
      }
      return r;
    };
    const esbocar = (el, niveis, recuo, linhas) => {
      if (linhas.length >= 60) return;
      linhas.push(recuo + descrever(el) + tamanho(el));
      if (niveis > 0) for (const filho of [...el.children].slice(0, 10)) esbocar(filho, niveis - 1, recuo + '  ', linhas);
    };
    const ultimaResposta = {};
    for (const s of ${j(p.resposta)}) {
      const achados = document.querySelectorAll(s);
      if (achados.length === 0) continue;
      const linhas = [];
      esbocar(achados[achados.length - 1], 4, '', linhas);
      ultimaResposta[s] = linhas;
    }
    const procurado = ${j(p.procurar)};
    const ondeAparece = [];
    const vistos = new Set();
    const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (andar.nextNode() && ondeAparece.length < 8) {
      const el = andar.currentNode.parentElement;
      if (!el || vistos.has(el) || !andar.currentNode.nodeValue.includes(procurado)) continue;
      if (el.closest('script, style, noscript, template')) continue;
      vistos.add(el);
      const cadeia = [];
      for (let a = el; a && a !== document.body && cadeia.length < 30; a = a.parentElement) cadeia.push(descrever(a) + tamanho(a));
      ondeAparece.push(cadeia);
    }
    return {
      caminho: location.pathname.split('/').slice(0, 2).join('/'),
      contagens: { caixa: contar(${j(p.caixa)}), parar: contar(${j(p.parar)}), resposta: contar(${j(p.resposta)}) },
      ultimaResposta,
      ondeAparece,
    };
  })()`;
}

// ---------- teste do anexo ----------
// Mede se o programa consegue anexar um arquivo na caixa, sem enviar. Três jeitos: fingir um "colar"
// com o arquivo dentro e pôr o arquivo direto no <input type="file"> da página (os dois que o llm-god
// usa pra imagem), e fingir "arrastar e soltar" o arquivo na caixa. Nada aqui aperta enviar.

export type JeitoDeAnexar = 'colar' | 'soltar' | 'input';
/** Na ordem em que o teste tenta: o primeiro que faz o nome do arquivo aparecer na página, vence. */
export const JEITOS_DE_ANEXAR: readonly JeitoDeAnexar[] = ['colar', 'soltar', 'input'];

/** Acha a caixa visível (a mesma regra do scriptAcharCaixa) e guarda em `caixa`. */
const ACHAR_CAIXA = (candidatos: readonly string[]): string => `let caixa = null;
    for (const s of ${j(candidatos)}) {
      const el = document.querySelector(s);
      if (el && visivel(el)) { caixa = el; break; }
    }`;

/**
 * Dispara um jeito de anexar e devolve { disparou, detalhe }. `disparou` false = faltou a caixa ou um
 * input que aceite .txt. O detalhe diz se a página tratou o evento (chamou preventDefault), que é um
 * sinal de que ela tem quem ouça aquele jeito.
 */
export function scriptAnexar(
  candidatosCaixa: readonly string[],
  jeito: JeitoDeAnexar,
  arquivo: ArquivoDeTexto,
): string {
  return `(() => { /*anexar*/
    ${VISIVEL}
    ${ACHAR_CAIXA(candidatosCaixa)}
    const arquivo = new File([${j(arquivo.conteudo)}], ${j(arquivo.nome)}, { type: 'text/plain' });
    const pacote = () => { const dt = new DataTransfer(); dt.items.add(arquivo); return dt; };
    const tratou = (ev) => (ev.defaultPrevented ? 'a página tratou o evento' : 'a página não tratou o evento');
    const jeito = ${j(jeito)};
    if (jeito === 'input') {
      // accept vazio aceita tudo; "image/*" não serve (o teste no Chromium pegou isso).
      const ACEITA_TXT = ['*', '*/*', 'text/*', 'text/plain', '.txt'];
      const aceita = (i) => {
        const tipos = (i.getAttribute('accept') || '').toLowerCase().split(',').map((t) => t.trim()).filter((t) => t !== '');
        return tipos.length === 0 || tipos.some((t) => ACEITA_TXT.includes(t));
      };
      const inputs = [...document.querySelectorAll('input[type="file"]')];
      const alvo = inputs.find(aceita);
      if (!alvo) {
        return { disparou: false, detalhe: inputs.length === 0 ? 'nenhum input de arquivo na página' : 'nenhum dos ' + inputs.length + ' inputs de arquivo aceita .txt' };
      }
      alvo.files = pacote().files;
      alvo.dispatchEvent(new Event('input', { bubbles: true }));
      alvo.dispatchEvent(new Event('change', { bubbles: true }));
      return { disparou: true, detalhe: 'arquivo posto no input de arquivo ' + (inputs.indexOf(alvo) + 1) + ' de ' + inputs.length };
    }
    if (!caixa) return { disparou: false, detalhe: 'caixa não achada' };
    caixa.focus();
    if (jeito === 'colar') {
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: pacote() });
      caixa.dispatchEvent(ev);
      return { disparou: true, detalhe: 'colar na caixa; ' + tratou(ev) };
    }
    // Soltar: o navegador manda "entrou", "está por cima" e "soltou", sempre com o mesmo pacote.
    const dt = pacote();
    const arrastar = (tipo) => {
      const ev = new DragEvent(tipo, { bubbles: true, cancelable: true, dataTransfer: dt });
      caixa.dispatchEvent(ev);
      return ev;
    };
    arrastar('dragenter');
    arrastar('dragover');
    return { disparou: true, detalhe: 'soltar na caixa; ' + tratou(arrastar('drop')) };
  })()`;
}

/**
 * Onde o texto procurado (o nome do arquivo de teste) aparece na página, em texto ou em title,
 * aria-label e alt: a cadeia de pais de cada lugar, de dentro pra fora, só estrutura. E quantos
 * caracteres a caixa tem (se o "colar" virou texto em vez de anexo, ela cresce).
 */
export function scriptOlharAnexo(candidatosCaixa: readonly string[], procurar: string): string {
  return `(() => { /*olhar-anexo*/
    ${VISIVEL}
    ${DESCREVER_ELEMENTO}
    ${TAMANHO}
    const procurado = ${j(procurar)};
    const lugares = new Set();
    const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (andar.nextNode() && lugares.size < 4) {
      const el = andar.currentNode.parentElement;
      if (!el || el.closest('script, style, noscript, template')) continue;
      if (andar.currentNode.nodeValue.includes(procurado)) lugares.add(el);
    }
    for (const el of document.querySelectorAll('[title], [aria-label], [alt]')) {
      if (lugares.size >= 4) break;
      if (['title', 'aria-label', 'alt'].some((a) => (el.getAttribute(a) || '').includes(procurado))) lugares.add(el);
    }
    const cadeias = [...lugares].map((el) => {
      const cadeia = [];
      for (let a = el; a && a !== document.body && cadeia.length < 12; a = a.parentElement) cadeia.push(descrever(a) + tamanho(a));
      return cadeia;
    });
    ${ACHAR_CAIXA(candidatosCaixa)}
    return { cadeias, caixa: caixa === null ? null : (caixa.innerText || '').length };
  })()`;
}

/** Os inputs de arquivo da página, descritos, com o accept (o que cada um aceita). */
export function scriptInputsDeArquivo(): string {
  return `(() => { /*inputs*/
    ${DESCREVER_ELEMENTO}
    return [...document.querySelectorAll('input[type="file"]')]
      .slice(0, 10)
      .map((i) => descrever(i) + ' accept=' + JSON.stringify((i.getAttribute('accept') || '').slice(0, 120)) + (i.multiple ? ' multiple' : ''));
  })()`;
}

// ---------- a conversa inteira ----------
// O Claude só desenha as mensagens perto da tela (lista virtualizada: cada linha tem data-index) e o Gemini
// só carrega as antigas quando a conversa rola pro topo. Por isso o script rola: sobe até parar de aparecer
// mensagem e desce aos poucos, recolhendo o que aparece. No fim, volta pro fim da conversa.

/** O que a colheita mediu: só estrutura e contagens, nunca o texto (é isso que vai pro log). */
export interface ResumoDaColheita {
  /** O elemento que rola (descrito como no raio-x) ou o motivo de não ter achado. */
  readonly container: string;
  /** Quantas vezes rolar pro topo trouxe mensagens antigas. */
  readonly carregamentos: number;
  /** Quantos passos de rolagem a colheita deu. */
  readonly passos: number;
  readonly ms: number;
  /** A colheita parou pelo tempo: pode faltar parte. */
  readonly esgotou: boolean;
  /** Quantas mensagens estavam na página antes de rolar e quantas foram recolhidas. */
  readonly antes: { readonly perguntas: number; readonly respostas: number };
  readonly colhidas: { readonly perguntas: number; readonly respostas: number };
  /** Lista virtualizada: o menor e o maior data-index vistos e quantos faltaram no meio. */
  readonly indices: { readonly min: number; readonly max: number; readonly buracos: number } | null;
  readonly caracteres: number;
  /** Mensagens recolhidas sem texto (ex.: só uma imagem). */
  readonly vazias: number;
}

/**
 * Lê a conversa inteira da página. Devolve o resumo da colheita e, se `somenteContar` for false, as mensagens
 * em ordem ({ autor, texto }). A ordem vem do data-index quando todas as mensagens têm um; senão, da ordem
 * em que apareceram rolando de cima pra baixo.
 */
export function scriptColherConversa(p: {
  readonly pergunta: readonly LeituraDeMensagem[];
  readonly resposta: readonly LeituraDeMensagem[];
  readonly somenteContar: boolean;
  readonly limiteMs: number;
}): string {
  return `(async () => { /*colher*/
    ${DESCREVER_ELEMENTO}
    const inicio = Date.now();
    const passou = () => Date.now() - inicio;
    const limite = ${j(p.limiteMs)};
    const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
    const escolher = (ls) => ls.find((l) => document.querySelector(l.mensagem) !== null) ?? ls[0];
    const lp = escolher(${j(p.pergunta)});
    const lr = escolher(${j(p.resposta)});
    // Mensagem dentro de mensagem do mesmo seletor conta uma vez (a de fora).
    const externos = (raiz, sel) => {
      const els = [...raiz.querySelectorAll(sel)];
      return els.filter((e) => !els.some((o) => o !== e && o.contains(e)));
    };
    const ler = (el) => (el.innerText || el.textContent || '').trim();
    const texto = (el, l) => {
      if (l.conteudo === undefined) return ler(el);
      const blocos = [...el.querySelectorAll(l.conteudo)];
      return blocos
        .filter((b) => !blocos.some((o) => o !== b && o.contains(b)))
        .map(ler)
        .filter((t) => t !== '')
        .join(l.juntar ?? '\\n\\n');
    };
    const naTela = () =>
      [
        ...externos(document, lp.mensagem).map((el) => ({ el, autor: 'usuario', l: lp })),
        ...externos(document, lr.mensagem).map((el) => ({ el, autor: 'ia', l: lr })),
      ].sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const contar = (ms) => ({ perguntas: ms.filter((m) => m.autor === 'usuario').length, respostas: ms.filter((m) => m.autor === 'ia').length });
    const rolavel = (el) => /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 4;

    const antes = naTela();
    let c = null;
    const ultima = antes.length > 0 ? antes[antes.length - 1].el : null;
    for (let a = ultima ? ultima.parentElement : null; a && c === null; a = a.parentElement) if (rolavel(a)) c = a;
    if (c === null && document.scrollingElement && document.scrollingElement.scrollHeight > document.scrollingElement.clientHeight + 4) c = document.scrollingElement;

    // 1. Sobe até parar de aparecer coisa nova (o Gemini carrega as mensagens antigas assim).
    let carregamentos = 0;
    if (c !== null) {
      let parado = 0;
      let qtd = antes.length;
      let altura = c.scrollHeight;
      while (parado < 3 && passou() < limite / 2) {
        c.scrollTop = 0;
        await dorme(700);
        const agora = naTela().length;
        if (agora > qtd || c.scrollHeight > altura + 4) {
          carregamentos++;
          parado = 0;
        } else parado++;
        qtd = agora;
        altura = c.scrollHeight;
      }
    }

    // 2. Desce aos poucos recolhendo o que aparece (a lista virtualizada só desenha o pedaço perto da tela).
    const vistas = new Map();
    const semIndice = new WeakMap();
    let novas = 0;
    let ordem = 0;
    const chave = (m) => {
      const linha = m.el.closest('[data-index]');
      if (linha !== null) {
        const n = externos(linha, m.l.mensagem).indexOf(m.el);
        return { k: m.autor + ':i' + linha.getAttribute('data-index') + ':' + n, indice: Number(linha.getAttribute('data-index')) };
      }
      let k = semIndice.get(m.el);
      if (k === undefined) {
        k = m.autor + ':e' + novas++;
        semIndice.set(m.el, k);
      }
      return { k, indice: null };
    };
    const colher = () => {
      for (const m of naTela()) {
        const { k, indice } = chave(m);
        const t = texto(m.el, m.l);
        const ja = vistas.get(k);
        if (ja === undefined) vistas.set(k, { autor: m.autor, texto: t, indice, ordem: ordem++ });
        else if (t.length > ja.texto.length) ja.texto = t;
      }
    };
    let passos = 0;
    if (c === null) {
      colher();
      passos = 1;
    } else {
      let pos = 0;
      for (;;) {
        c.scrollTop = pos;
        await dorme(250);
        colher();
        passos++;
        if (c.scrollTop + c.clientHeight >= c.scrollHeight - 4 || passou() > limite) break;
        pos = c.scrollTop + Math.max(80, Math.floor(c.clientHeight * 0.6));
      }
      c.scrollTop = c.scrollHeight;
    }

    const lista = [...vistas.values()];
    const comIndice = lista.length > 0 && lista.every((v) => v.indice !== null);
    lista.sort((a, b) => (comIndice ? a.indice - b.indice || a.ordem - b.ordem : a.ordem - b.ordem));
    let indices = null;
    if (comIndice) {
      const usados = new Set(lista.map((v) => v.indice));
      const min = Math.min(...usados);
      const max = Math.max(...usados);
      indices = { min, max, buracos: max - min + 1 - usados.size };
    }
    const resumo = {
      container: c === null ? 'nenhum (sem rolagem)' : descrever(c),
      carregamentos,
      passos,
      ms: passou(),
      esgotou: passou() > limite,
      antes: contar(antes),
      colhidas: contar(lista),
      indices,
      caracteres: lista.reduce((s, v) => s + v.texto.length, 0),
      vazias: lista.filter((v) => v.texto === '').length,
    };
    return ${j(p.somenteContar)} ? { resumo } : { resumo, mensagens: lista.map((v) => ({ autor: v.autor, texto: v.texto })) };
  })()`;
}

// ---------- o seletor de modelo (medição) ----------
// Pra escolher o modelo pela janela, primeiro a medição: qual botão abre o seletor de modelo em cada site e
// que opções ele mostra. Só estrutura, o rótulo dos botões e o nome das opções (nunca com @). Nunca envia.

/** Rótulo que parece de modelo (Opus, GPT, Flash, Pro, Medium...). */
const PARECE_MODELO = String.raw`(opus|sonnet|haiku|claude|gpt|\bo\d|4o|thinking|pensamento|racioc|flash|\bpro\b|ultra|gemini|medium|high|low|auto|instant|fast|r[aá]pido|modelo|model)`;
/** Rótulo de botão que leva pra assinatura: nunca clicar. */
const PARECE_ASSINATURA = String.raw`(upgrade|assin|plano|\bplan|pricing|compr|buy|try|gr[aá]tis|free trial|get )`;

const ROTULO_CURTO = `const rotuloCurto = (el) => (el.getAttribute('aria-label') || el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 60);`;

/**
 * Os botões que parecem o seletor de modelo (descritos, com o rótulo) e o centro do primeiro que abre um
 * menu (aria-haspopup), pra um clique de verdade. Botão de assinatura nunca entra.
 */
export function scriptCandidatosDeModelo(): string {
  return `(() => { /*modelos*/
    ${VISIVEL}
    ${DESCREVER_ELEMENTO}
    ${ROTULO_CURTO}
    const modelo = new RegExp(${j(PARECE_MODELO)}, 'i');
    const assinatura = new RegExp(${j(PARECE_ASSINATURA)}, 'i');
    const candidatos = [...document.querySelectorAll('button, [role="button"]')]
      .filter(visivel)
      .map((el) => ({ el, t: rotuloCurto(el), menu: /^(menu|listbox|true|dialog)$/.test(el.getAttribute('aria-haspopup') || '') }))
      .filter((c) => c.t !== '' && !c.t.includes('@') && modelo.test(c.t) && !assinatura.test(c.t));
    const descrito = (c) => descrever(c.el) + ' "' + c.t + '"' + (c.menu ? ' [abre menu]' : '');
    const alvo = candidatos.find((c) => c.menu) ?? null;
    let centro = null;
    if (alvo !== null) {
      const r = alvo.el.getBoundingClientRect();
      centro = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { candidatos: candidatos.slice(0, 8).map(descrito), alvo: alvo === null ? null : descrito(alvo), centro };
  })()`;
}

/** As opções do menu que estiver aberto (descritas, com o rótulo), até 30. */
export function scriptOpcoesDoMenu(): string {
  return `(() => { /*opcoes*/
    ${VISIVEL}
    ${DESCREVER_ELEMENTO}
    ${ROTULO_CURTO}
    return [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]')]
      .filter(visivel)
      .slice(0, 30)
      .map((el) => descrever(el) + ' "' + rotuloCurto(el) + '"')
      .filter((s) => !s.includes('@'));
  })()`;
}

// ---------- escolher o modelo ----------

/** O botão do seletor de modelo (o primeiro candidato visível): o rótulo e o centro, pro clique de verdade. */
export function scriptBotaoDoModelo(candidatos: readonly string[]): string {
  return `(() => { /*botao-modelo*/
    ${VISIVEL}
    ${ROTULO_CURTO}
    for (const s of ${j(candidatos)}) {
      const el = [...document.querySelectorAll(s)].find(visivel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      return { rotulo: rotuloCurto(el), centro: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
    }
    return null;
  })()`;
}

/**
 * As opções de modelo do menu aberto: os itens de rádio (é como o ChatGPT mostra os modelos); sem rádio, os
 * itens comuns. Cada uma com o rótulo, se está marcada e o centro (pra clicar). Nunca com @.
 */
export function scriptOpcoesDeModelo(): string {
  return `(() => { /*opcoes-modelo*/
    ${VISIVEL}
    ${ROTULO_CURTO}
    const radio = [...document.querySelectorAll('[role="menuitemradio"]')].filter(visivel);
    const itens = radio.length > 0 ? radio : [...document.querySelectorAll('[role="menuitem"], [role="option"]')].filter(visivel);
    return itens
      .map((el) => {
        const r = el.getBoundingClientRect();
        const marcada = el.getAttribute('aria-checked') === 'true' || el.getAttribute('data-state') === 'checked'
          || el.hasAttribute('data-model-selected') || el.getAttribute('aria-selected') === 'true';
        return { rotulo: rotuloCurto(el), marcada, centro: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
      })
      .filter((o) => o.rotulo !== '' && !o.rotulo.includes('@'))
      .slice(0, 40);
  })()`;
}

/** Opções visíveis do nível de raciocínio e controles que abrem o submenu dele. Nunca lê texto da conversa. */
export function scriptOpcoesDeForca(): string {
  return `(() => { /*opcoes-forca*/
    ${VISIVEL}
    ${ROTULO_CURTO}
    const normalizar = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const niveisConhecidos = new Set(['low', 'baixo', 'baixa', 'medium', 'medio', 'media', 'high', 'alto', 'alta']);
    const elementos = [...document.querySelectorAll('[role="menuitemradio"], [role="option"], [role="radio"], [role="menuitem"], button, [role="button"], [role="combobox"]')].filter(visivel);
    const niveis = [];
    const acionadores = [];
    for (const el of elementos) {
      const rotulo = rotuloCurto(el);
      if (!rotulo || rotulo.includes('@')) continue;
      const palavras = normalizar(rotulo).match(/[a-z0-9]+/g) || [];
      const encontrados = [...new Set(palavras.filter((p) => niveisConhecidos.has(p)))];
      const r = el.getBoundingClientRect();
      const item = {
        rotulo,
        marcada: el.getAttribute('aria-checked') === 'true' || el.getAttribute('data-state') === 'checked'
          || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true',
        centro: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      };
      if (encontrados.length === 1) niveis.push(item);
      if (/thinking|reasoning|racioc|nivel de pensamento|nivel de raciocinio/.test(normalizar(rotulo))) acionadores.push(item);
    }
    return { niveis: niveis.slice(0, 12), acionadores: acionadores.slice(0, 4) };
  })()`;
}
