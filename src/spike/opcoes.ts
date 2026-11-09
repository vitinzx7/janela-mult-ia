// Sem import de electron de propósito: o teste confere cada flag sem subir o Electron.

export const PARTICAO = 'persist:janela-multi-ia';

export interface OpcoesDoPainel {
  readonly contextIsolation: boolean;
  readonly sandbox: boolean;
  readonly nodeIntegration: boolean;
  readonly nodeIntegrationInWorker: boolean;
  readonly nodeIntegrationInSubFrames: boolean;
  readonly webviewTag: boolean;
  readonly webSecurity: boolean;
  readonly allowRunningInsecureContent: boolean;
  // O corretor baixa dicionário de servidor do Google: rede que não é das IAs.
  readonly spellcheck: boolean;
  readonly partition: string;
}

// Sem `preload`: a ausência da chave é parte do contrato (o teste confere).
export function opcoesDoPainel(): OpcoesDoPainel {
  return {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    spellcheck: false,
    partition: PARTICAO,
  };
}
