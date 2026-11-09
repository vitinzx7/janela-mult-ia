// Scripts que rodam DENTRO da página (mundo isolado). Cada um é uma expressão autocontida:
// os argumentos entram por JSON.stringify, nunca por concatenação de texto cru.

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

/** innerText (sem espaços nas pontas) da última resposta, ou null se não há nenhuma. */
export function scriptLerUltimaResposta(candidatos: readonly string[]): string {
  return `(() => {
    for (const s of ${j(candidatos)}) {
      const todos = document.querySelectorAll(s);
      if (todos.length === 0) continue;
      const texto = (todos[todos.length - 1].innerText || '').trim();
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
