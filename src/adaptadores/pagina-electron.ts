import type { WebContents } from 'electron';
import type { Modificador, Pagina, Tecla } from './pagina';

// Mundo isolado próprio, como o de uma extensão do Chrome: compartilha o DOM com a página,
// mas o JavaScript da página não vê nem altera o nosso.
export const MUNDO_ISOLADO = 1000;

export class PaginaElectron implements Pagina {
  constructor(private readonly wc: WebContents) {}

  executar(script: string): Promise<unknown> {
    return this.wc.executeJavaScriptInIsolatedWorld(MUNDO_ISOLADO, [{ code: script }]);
  }

  async inserirTexto(texto: string): Promise<void> {
    this.wc.focus();
    await this.wc.insertText(texto);
  }

  async teclar(tecla: Tecla, modificadores: readonly Modificador[] = []): Promise<void> {
    this.wc.focus();
    const modifiers = [...modificadores];
    this.wc.sendInputEvent({ type: 'keyDown', keyCode: tecla, modifiers });
    if (tecla === 'Enter') this.wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
    this.wc.sendInputEvent({ type: 'keyUp', keyCode: tecla, modifiers });
  }

  async clicar(x: number, y: number): Promise<void> {
    const ponto = { x: Math.round(x), y: Math.round(y) };
    this.wc.sendInputEvent({ type: 'mouseMove', ...ponto });
    this.wc.sendInputEvent({ type: 'mouseDown', ...ponto, button: 'left', clickCount: 1 });
    this.wc.sendInputEvent({ type: 'mouseUp', ...ponto, button: 'left', clickCount: 1 });
  }

  async navegar(url: string): Promise<void> {
    await this.wc.loadURL(url);
  }

  url(): string {
    return this.wc.getURL();
  }
}
