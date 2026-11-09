// O que um adaptador precisa da página de uma IA. Em produção é o webContents do painel
// (PaginaElectron); nos testes, um falso. Só os adaptadores usam isto.

export type Tecla = 'Enter' | 'Backspace' | 'Escape';
export type Modificador = 'shift' | 'control';

export interface Pagina {
  /** Roda o script num mundo isolado (o JS da página não enxerga nem altera o nosso) e devolve o resultado. */
  executar(script: string): Promise<unknown>;
  /** Digita no elemento com foco como teclado (funciona com editores como ProseMirror e Quill). */
  inserirTexto(texto: string): Promise<void>;
  /** Aperta uma tecla no elemento com foco. */
  teclar(tecla: Tecla, modificadores?: readonly Modificador[]): Promise<void>;
  /**
   * Clique de mouse de verdade (o mesmo de uma pessoa) no ponto da página. Alguns menus (Radix, no ChatGPT)
   * abrem no pointerdown e ignoram o click() de script.
   */
  clicar(x: number, y: number): Promise<void>;
  /** Navega e espera a página terminar de carregar. */
  navegar(url: string): Promise<void>;
  /** URL atual (ex.: pra saber se o painel caiu na tela de login). */
  url(): string;
}
