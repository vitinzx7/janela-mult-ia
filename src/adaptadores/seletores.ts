// O ÚNICO arquivo com seletores e endereços dos sites. Quando um site muda o HTML,
// o conserto é aqui (a ordem da lista importa: o primeiro candidato que acha, vence).
//
// Origem de cada candidato:
//  - "visto no raio-x de 09/11": o teste logado de 2026-11-09 mediu a página de verdade e esse
//    seletor achou o elemento certo (o de parar, aparecendo gerando e sumindo no fim).
//  - "achou no spike logado": o spike (8/11, logado) usou a lista de caixa e pelo menos UM dos
//    candidatos achou a caixa em cada site. Não sabemos qual (coletivo).
// Candidato que o raio-x mostrou que não existe mais foi apagado. Pra achar um novo: "Testar
// adaptadores" logado e ler as linhas `viu` e `RAIO-X` do log (ver README).
// Preferimos atributo estrutural (data-testid, nome de tag, classe) a aria-label, que muda com a
// língua: no raio-x de 09/11 o Claude e o Gemini estavam em português e o ChatGPT em inglês.

import type { IaId } from '../nucleo/tipos';

/** Como achar a resposta: a mensagem inteira da IA e, dentro dela, só o texto da resposta. */
export interface LeituraDeResposta {
  /** Cada mensagem da IA; a última do documento é a mais nova. */
  readonly mensagem: string;
  /**
   * Os blocos de texto da resposta dentro da mensagem, sem rótulo de acessibilidade, raciocínio
   * ou botões. Sem isto, vale o texto da mensagem inteira.
   */
  readonly conteudo?: string;
}

export interface SiteWeb {
  readonly ia: IaId;
  readonly host: string;
  /** Caminhos do mesmo host que são tela de login. NÃO VERIFICADO. */
  readonly caminhosDeLogin: readonly string[];
  readonly urlConversaNova: string;
  /** Onde se escreve. */
  readonly caixa: readonly string[];
  /** Botão de parar: visível = a IA está gerando. */
  readonly parar: readonly string[];
  readonly resposta: readonly LeituraDeResposta[];
}

export const SITES_WEB: Readonly<Record<IaId, SiteWeb>> = {
  claude: {
    ia: 'claude',
    host: 'claude.ai',
    caminhosDeLogin: ['/login', '/logout'],
    urlConversaNova: 'https://claude.ai/new',
    caixa: [
      'div.ProseMirror[contenteditable="true"]', // visto no raio-x de 09/11 (os 3 acham a mesma caixa)
      '[data-testid="chat-input"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    parar: [
      'button[data-testid="chat-input-stop"]', // visto no raio-x de 09/11 ("Interromper resposta")
    ],
    resposta: [
      // visto no raio-x de 09/11: a mensagem traz um h3.sr-only ("Claude respondeu: ..."), o resumo do
      // raciocínio e a barra de botões; o texto da resposta fica só nos .standard-markdown.
      { mensagem: '[data-testid="assistant-message"]', conteudo: '.standard-markdown' },
    ],
  },
  chatgpt: {
    ia: 'chatgpt',
    host: 'chatgpt.com',
    caminhosDeLogin: ['/auth/login', '/auth/'],
    urlConversaNova: 'https://chatgpt.com/',
    caixa: [
      'div.ProseMirror[contenteditable="true"]', // visto no raio-x de 09/11
      '#prompt-textarea', // achou no spike logado; no raio-x de 09/11 não existia mais
      'textarea[name="prompt-textarea"]',
      'textarea[data-id="root"]',
    ],
    parar: [
      // Visto no raio-x de 09/11: botão com rótulo "Stop", sem data-testid. O raio-x não dizia se o
      // rótulo vinha do aria-label ou do title; fica um de cada até o próximo teste logado mostrar.
      'button[aria-label="Stop"]',
      'button[title="Stop"]',
    ],
    resposta: [
      // visto no raio-x de 09/11 (o [data-message-author-role] de antes sumiu)
      { mensagem: '[data-chatgpt-selection-message-id]', conteudo: '[data-markdown-text-style]' },
    ],
  },
  gemini: {
    ia: 'gemini',
    host: 'gemini.google.com',
    caminhosDeLogin: [],
    urlConversaNova: 'https://gemini.google.com/app',
    caixa: [
      'rich-textarea div.ql-editor[contenteditable="true"]', // visto no raio-x de 09/11 (os 3 acham a mesma caixa)
      'div.ql-editor[role="textbox"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    parar: [
      'button[aria-label="Parar resposta"]', // visto no raio-x de 09/11 (acendeu gerando, apagou no fim)
    ],
    resposta: [
      // visto no raio-x de 09/11: o message-content tem só o texto (o rótulo do raciocínio fica fora)
      { mensagem: 'model-response', conteudo: 'message-content' },
    ],
  },
};

/** Os seletores de resposta como texto, pro raio-x e o diagnóstico contarem: a mensagem e o conteúdo dentro dela. */
export function seletoresDeResposta(leituras: readonly LeituraDeResposta[]): string[] {
  return leituras.flatMap((l) => (l.conteudo === undefined ? [l.mensagem] : [l.mensagem, `${l.mensagem} ${l.conteudo}`]));
}
