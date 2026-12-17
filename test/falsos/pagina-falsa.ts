import type { Modificador, Pagina, Tecla } from '../../src/adaptadores/pagina';

export type TipoScript =
  | 'achar'
  | 'focar'
  | 'limpar'
  | 'ler'
  | 'gerando'
  | 'contar'
  | 'raio-x'
  | 'botoes'
  | 'botao-modelo'
  | 'opcoes-modelo'
  | 'opcoes-forca';
export type Chamada = string; // 'executar:focar', 'inserir:linha', 'tecla:Enter+shift', 'navegar:url'

function tipoDoScript(s: string): TipoScript {
  // As medições trazem uma marca no começo; vêm antes porque o corpo delas parece com os outros.
  if (s.includes('/*raio-x*/')) return 'raio-x';
  if (s.includes('/*botoes*/')) return 'botoes';
  if (s.includes('/*botao-modelo*/')) return 'botao-modelo';
  if (s.includes('/*opcoes-modelo*/')) return 'opcoes-modelo';
  if (s.includes('/*opcoes-forca*/')) return 'opcoes-forca';
  if (s.includes('/*ler*/')) return 'ler';
  if (s.includes('selectAll')) return 'limpar';
  if (s.includes('el.focus(); return s;')) return 'focar';
  if (s.includes('return true;')) return 'gerando';
  if (s.includes('.length;')) return 'contar';
  return 'achar';
}

/** Página que só grava o que o adaptador pediu. */
export class PaginaFalsa implements Pagina {
  readonly chamadas: Chamada[] = [];
  /** Os scripts recebidos, na ordem (pra conferir o que foi pra dentro da página). */
  readonly scripts: string[] = [];
  urlAtual = 'about:blank';
  /** Resposta por tipo de script; padrão: caixa achada, limpa, sem resposta, sem geração. */
  responder: (tipo: TipoScript) => unknown = (tipo) => {
    switch (tipo) {
      case 'achar':
      case 'focar':
        return '#caixa';
      case 'limpar':
        return true;
      case 'ler':
        return null;
      case 'gerando':
        return false;
      case 'contar':
      case 'raio-x':
        return {};
      case 'botoes':
        return [];
      case 'botao-modelo':
        return { rotulo: 'Seletor Gemini', centro: { x: 10, y: 20 } };
      case 'opcoes-modelo':
        return [];
      case 'opcoes-forca':
        return { niveis: [], acionadores: [] };
    }
  };
  aoNavegar?: (url: string) => void;

  async executar(script: string): Promise<unknown> {
    const tipo = tipoDoScript(script);
    this.chamadas.push(`executar:${tipo}`);
    this.scripts.push(script);
    return this.responder(tipo);
  }

  async inserirTexto(texto: string): Promise<void> {
    this.chamadas.push(`inserir:${texto}`);
  }

  async teclar(tecla: Tecla, modificadores: readonly Modificador[] = []): Promise<void> {
    this.chamadas.push(`tecla:${[tecla, ...modificadores].join('+')}`);
  }

  async clicar(x: number, y: number): Promise<void> {
    this.chamadas.push(`clique:${x},${y}`);
  }

  async navegar(url: string): Promise<void> {
    this.chamadas.push(`navegar:${url}`);
    this.urlAtual = url;
    this.aoNavegar?.(url);
  }

  url(): string {
    return this.urlAtual;
  }
}
