// Qual navegador externo abre os links que saem dos chats (os que não são de login).
// Sem import de electron de propósito: dá pra testar a decisão sem subir o Electron,
// como em sites.ts e opcoes.ts. Quem chama (main.ts) injeta a checagem de PATH e os efeitos.

/** Nomes do executável do Microsoft Edge no Linux, em ordem de preferência. */
export const CANDIDATOS_EDGE: readonly string[] = [
  'microsoft-edge-stable',
  'microsoft-edge',
  'microsoft-edge-beta',
  'microsoft-edge-dev',
];

/** O que fazer com um link externo: rodar um comando de navegador, ou deixar com o navegador do sistema. */
export type EscolhaDeNavegador =
  | { readonly tipo: 'comando'; readonly comando: string; readonly motivo: string }
  | { readonly tipo: 'sistema'; readonly motivo: string };

/**
 * Decide, sem nenhum efeito, qual navegador abre os links externos. É pura: quem chama injeta `existe`
 * (checa se um executável está no PATH) e aplica a escolha (rodar o comando ou cair pro navegador do sistema).
 *
 * `preferencia` vem da config (variável de ambiente JANELA_NAVEGADOR):
 * - vazia ou "edge": tenta o Edge; se não achar, cai pro navegador do sistema (o fallback do CLAUDE.md);
 * - "sistema"/"padrao"/"default": usa sempre o navegador do sistema (o jeito antigo);
 * - qualquer outra coisa: trata como um comando próprio (ex.: "firefox"); se não achar, cai pro do sistema.
 */
export function escolherNavegador(
  preferencia: string | undefined,
  existe: (comando: string) => boolean,
): EscolhaDeNavegador {
  const bruta = (preferencia ?? '').trim();
  const p = bruta.toLowerCase();

  if (p === 'sistema' || p === 'padrao' || p === 'padrão' || p === 'default') {
    return { tipo: 'sistema', motivo: 'a config pediu o navegador do sistema' };
  }

  if (p !== '' && p !== 'edge') {
    return existe(bruta)
      ? { tipo: 'comando', comando: bruta, motivo: `comando da config: ${bruta}` }
      : { tipo: 'sistema', motivo: `comando da config não achado (${bruta}): usando o navegador do sistema` };
  }

  const edge = CANDIDATOS_EDGE.find((c) => existe(c));
  return edge === undefined
    ? { tipo: 'sistema', motivo: 'Edge não achado: usando o navegador do sistema' }
    : { tipo: 'comando', comando: edge, motivo: `Edge achado: ${edge}` };
}
