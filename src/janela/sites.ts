// Endereços das IAs e decisões puras sobre janelas que a página tenta abrir (sem electron).
import type { IaId } from '../nucleo/tipos';

export interface Site {
  readonly ia: IaId;
  readonly nome: string;
  readonly url: string;
}

export const SITES: readonly Site[] = [
  { ia: 'claude', nome: 'Claude', url: 'https://claude.ai/new' },
  { ia: 'chatgpt', nome: 'ChatGPT', url: 'https://chatgpt.com/' },
  { ia: 'gemini', nome: 'Gemini', url: 'https://gemini.google.com/app' },
];

/** Onde fica uma conversa de cada site, pelo id que o adaptador lê do endereço (seletores.ts, conversaNoEndereco). */
const CONVERSA: Readonly<Record<IaId, string>> = {
  claude: 'https://claude.ai/chat/',
  chatgpt: 'https://chatgpt.com/c/',
  gemini: 'https://gemini.google.com/app/',
};

/**
 * O endereço pra reabrir a conversa de uma tarefa. O id veio da página (é dado): só letras, números, _ e -, senão
 * null (nada de barra, ponto ou ? que mude o caminho).
 */
export function enderecoDaConversa(ia: IaId, id: string): string | null {
  return /^[\w-]{1,128}$/.test(id) ? `${CONVERSA[ia]}${id}` : null;
}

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
