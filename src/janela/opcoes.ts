// Sem import de electron de propósito: o teste confere cada flag sem subir o Electron.

export const PARTICAO_IAS = 'persist:janela-multi-ia';
/** Sem "persist:" = só em memória. A barra nunca divide cookie nem storage com as IAs. */
export const PARTICAO_BARRA = 'janela-barra';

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
    partition: PARTICAO_IAS,
  };
}

export interface OpcoesDaBarra extends OpcoesDoPainel {
  readonly preload: string;
}

/** A barra é outra superfície: tem preload (só o mínimo via contextBridge) e partição própria. */
export function opcoesDaBarra(caminhoPreload: string): OpcoesDaBarra {
  return { ...opcoesDoPainel(), partition: PARTICAO_BARRA, preload: caminhoPreload };
}
