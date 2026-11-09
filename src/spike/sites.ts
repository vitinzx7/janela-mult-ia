// Dados e decisões puras do spike (sem electron).

export type IdPainel = 'claude' | 'chatgpt' | 'gemini';

export interface SiteSpike {
  readonly id: IdPainel;
  readonly nome: string;
  readonly url: string;
  // NÃO VERIFICADO: palpite sobre o DOM atual de cada site. O log do spike diz qual achou.
  readonly seletoresCaixa: readonly string[];
}

export const SITES: readonly SiteSpike[] = [
  {
    id: 'claude',
    nome: 'Claude',
    url: 'https://claude.ai/new',
    seletoresCaixa: [
      'div.ProseMirror[contenteditable="true"]',
      '[data-testid="chat-input"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
  },
  {
    id: 'chatgpt',
    nome: 'ChatGPT',
    url: 'https://chatgpt.com/',
    seletoresCaixa: [
      '#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]',
      'textarea[name="prompt-textarea"]',
      'textarea[data-id="root"]',
    ],
  },
  {
    id: 'gemini',
    nome: 'Gemini',
    url: 'https://gemini.google.com/app',
    seletoresCaixa: [
      'rich-textarea div.ql-editor[contenteditable="true"]',
      'div.ql-editor[role="textbox"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
  },
];

export const TEXTO_TESTE = 'Teste do spike da Janela Multi-IA: responda só OK.';

export const DOMINIOS_DE_LOGIN: readonly string[] = [
  'accounts.google.com',
  'appleid.apple.com',
  'login.live.com',
  'login.microsoftonline.com',
  'auth.openai.com',
  'auth0.openai.com',
  'claude.ai',
  'chatgpt.com',
  'gemini.google.com',
];

export type DecisaoAbertura =
  | { readonly acao: 'popup'; readonly motivo: string }
  | { readonly acao: 'externo'; readonly motivo: string }
  | { readonly acao: 'negar'; readonly motivo: string };

// [REVISAR] subdomínio de domínio conhecido (ex.: www.claude.ai) conta como conhecido.
function dominioConhecido(host: string): boolean {
  return DOMINIOS_DE_LOGIN.some((d) => host === d || host.endsWith(`.${d}`));
}

export function decidirAbertura(url: string): DecisaoAbertura {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { acao: 'negar', motivo: 'url inválida' };
  }
  if (u.protocol !== 'https:') return { acao: 'negar', motivo: `protocolo ${u.protocol} não é https` };
  if (dominioConhecido(u.hostname)) return { acao: 'popup', motivo: `domínio de login conhecido (${u.hostname})` };
  return { acao: 'externo', motivo: `https de fora (${u.hostname}) vai pro navegador do sistema` };
}

export function scriptAcharCaixa(seletores: readonly string[]): string {
  return `(() => {
    const candidatos = ${JSON.stringify(seletores)};
    for (const s of candidatos) {
      const el = document.querySelector(s);
      if (el && el.getClientRects().length > 0) { el.focus(); return s; }
    }
    return null;
  })()`;
}
