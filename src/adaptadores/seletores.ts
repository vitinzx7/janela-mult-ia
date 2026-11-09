// O ÚNICO arquivo com seletores e endereços dos sites. Quando um site muda o HTML,
// o conserto é aqui (a ordem da lista importa: o primeiro candidato que acha, vence).
//
// Origem de cada candidato:
//  - "achou no spike logado": o spike (8/11, logado nos 3 sites) usou esta lista de caixa e pelo
//    menos UM dos candidatos achou a caixa em cada site. Não sabemos qual (coletivo).
//  - "NÃO VERIFICADO": palpite sobre o DOM atual, nunca visto numa página real.
// Preferimos atributo estrutural (data-testid, nome de tag, classe) a aria-label/texto, porque o
// Claude está em inglês e o Gemini em português. Onde só há aria-label, vão as duas línguas.

import type { IaId } from '../nucleo/tipos';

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
  /** O conteúdo de cada resposta da IA (a última do documento é a mais nova). */
  readonly resposta: readonly string[];
}

export const SITES_WEB: Readonly<Record<IaId, SiteWeb>> = {
  claude: {
    ia: 'claude',
    host: 'claude.ai',
    caminhosDeLogin: ['/login', '/logout'],
    urlConversaNova: 'https://claude.ai/new',
    caixa: [
      'div.ProseMirror[contenteditable="true"]', // achou no spike logado (um dos 3 da lista)
      '[data-testid="chat-input"]', // achou no spike logado (um dos 3 da lista)
      'div[contenteditable="true"][role="textbox"]', // achou no spike logado (um dos 3 da lista)
    ],
    parar: [
      'button[aria-label="Stop response"]', // NÃO VERIFICADO (inglês)
      'button[aria-label="Parar resposta"]', // NÃO VERIFICADO (português, por garantia)
      '[data-testid="stop-button"]', // NÃO VERIFICADO
    ],
    resposta: [
      '.font-claude-response', // NÃO VERIFICADO
      '[data-testid="assistant-message"]', // NÃO VERIFICADO
      'div[data-is-streaming]', // NÃO VERIFICADO
    ],
  },
  chatgpt: {
    ia: 'chatgpt',
    host: 'chatgpt.com',
    caminhosDeLogin: ['/auth/login', '/auth/'],
    urlConversaNova: 'https://chatgpt.com/',
    caixa: [
      '#prompt-textarea', // achou no spike logado (um dos 4 da lista)
      'div.ProseMirror[contenteditable="true"]', // achou no spike logado (um dos 4 da lista)
      'textarea[name="prompt-textarea"]', // achou no spike logado (um dos 4 da lista)
      'textarea[data-id="root"]', // achou no spike logado (um dos 4 da lista)
    ],
    parar: [
      'button[data-testid="stop-button"]', // NÃO VERIFICADO
      'button[aria-label="Stop streaming"]', // NÃO VERIFICADO (inglês)
      'button[aria-label="Interromper streaming"]', // NÃO VERIFICADO (português)
    ],
    resposta: [
      '[data-message-author-role="assistant"]', // NÃO VERIFICADO
      'article [data-message-author-role="assistant"] .markdown', // NÃO VERIFICADO
    ],
  },
  gemini: {
    ia: 'gemini',
    host: 'gemini.google.com',
    caminhosDeLogin: [],
    urlConversaNova: 'https://gemini.google.com/app',
    caixa: [
      'rich-textarea div.ql-editor[contenteditable="true"]', // achou no spike logado (um dos 3 da lista)
      'div.ql-editor[role="textbox"]', // achou no spike logado (um dos 3 da lista)
      'div[contenteditable="true"][role="textbox"]', // achou no spike logado (um dos 3 da lista)
    ],
    parar: [
      'button.stop', // NÃO VERIFICADO
      'button[aria-label="Stop response"]', // NÃO VERIFICADO (inglês)
      'button[aria-label="Parar resposta"]', // NÃO VERIFICADO (português)
    ],
    resposta: [
      'model-response message-content', // NÃO VERIFICADO
      'message-content.model-response-text', // NÃO VERIFICADO
      '.model-response-text', // NÃO VERIFICADO
    ],
  },
};
