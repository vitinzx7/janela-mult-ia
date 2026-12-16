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
import type { JeitoDeAnexar } from './scripts';

/** Como ler uma mensagem (da IA ou sua): a mensagem inteira e, dentro dela, só o texto. */
export interface LeituraDeMensagem {
  /** Cada mensagem; a última do documento é a mais nova. */
  readonly mensagem: string;
  /**
   * Os blocos de texto dentro da mensagem, sem rótulo de acessibilidade, raciocínio ou botões.
   * Sem isto, vale o texto da mensagem inteira.
   */
  readonly conteudo?: string;
  /** Com o que juntar os blocos (padrão: uma linha em branco, como parágrafos). */
  readonly juntar?: string;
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
  readonly resposta: readonly LeituraDeMensagem[];
  /** As suas mensagens (a pergunta), pra memória única. */
  readonly pergunta: readonly LeituraDeMensagem[];
  /** Como anexar um arquivo na caixa sem enviar. */
  readonly anexar: JeitoDeAnexar;
  /**
   * O botão que abre o seletor de modelo (o primeiro visível vence). As opções são lidas do menu que ele abre:
   * os itens de rádio (role=menuitemradio), que é como o ChatGPT mostra os modelos; sem rádio, os itens comuns.
   */
  readonly seletorDeModelo: readonly string[];
  /**
   * O id da conversa no endereço: expressão aplicada no caminho da URL, com o id no grupo 1. Padrão conhecido
   * do endereço de cada site, NÃO VERIFICADO no log (o log só guarda o host).
   */
  readonly conversaNoEndereco: string;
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
    pergunta: [
      // visto no raio-x de 09/11: tem só o texto enviado (41 caracteres, os mesmos do texto do teste)
      { mensagem: '[data-testid="user-message"]' },
    ],
    anexar: 'colar', // medido no teste do anexo logado de 09/11 (2 rodadas)
    // visto na medição dos modelos de 09/11 ("Modelo: Opus 5.5 Alto")
    seletorDeModelo: ['button[data-testid="model-selector-dropdown"]'],
    conversaNoEndereco: '^/chat/([\\w-]+)',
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
      // Visto no raio-x de 09/11: botão com rótulo "Stop", sem data-testid; o teste logado das 00:37
      // mostrou que o rótulo vem do aria-label (acendeu gerando, apagou no fim).
      'button[aria-label="Stop"]',
    ],
    resposta: [
      // visto no raio-x de 09/11 (o [data-message-author-role] de antes sumiu)
      { mensagem: '[data-chatgpt-selection-message-id]', conteudo: '[data-markdown-text-style]' },
    ],
    pergunta: [
      // visto no raio-x de 09/11: tem só o texto enviado (41 caracteres, os mesmos do texto do teste)
      { mensagem: '[data-user-message-bubble]' },
    ],
    anexar: 'colar', // medido no teste do anexo logado de 09/11 (2 rodadas)
    // visto na medição dos modelos de 09/11: abriu e mostrou os modelos como itens de rádio
    seletorDeModelo: [
      'button[aria-label="Select ChatGPT model"]',
      'button[data-selected-reasoning-effort][aria-haspopup]',
    ],
    conversaNoEndereco: '/c/([\\w-]+)',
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
    pergunta: [
      // visto no raio-x de 09/11: o user-query traz um h5 escondido (pra leitor de tela) que repete o
      // texto com um rótulo; o texto fica num p.query-text-line por linha.
      { mensagem: 'user-query', conteudo: '.query-text-line', juntar: '\n' },
    ],
    anexar: 'colar', // medido no teste do anexo logado de 09/11 (2 rodadas)
    // visto na medição dos modelos de 09/11 ("Abrir seletor de modo. No momento: Flash-Lite Médio"; sem
    // aria-haspopup). O rótulo é em português; o inglês fica de reserva, NÃO VERIFICADO.
    seletorDeModelo: ['button[aria-label^="Abrir seletor de modo"]', 'button[aria-label*="mode picker" i]'],
    conversaNoEndereco: '^/app/([\\w-]+)',
  },
};

/** Os seletores de resposta como texto, pro raio-x e o diagnóstico contarem: a mensagem e o conteúdo dentro dela. */
export function seletoresDeResposta(leituras: readonly LeituraDeMensagem[]): string[] {
  return leituras.flatMap((l) =>
    l.conteudo === undefined ? [l.mensagem] : [l.mensagem, `${l.mensagem} ${l.conteudo}`],
  );
}
