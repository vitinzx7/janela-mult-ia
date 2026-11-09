// Preload do painel (sandboxed): só pode usar require('electron'), por isso os nomes dos canais
// ficam repetidos aqui. O teste test/janela-ipc.test.ts confere que batem com ipc.ts.
import { contextBridge, ipcRenderer } from 'electron';

const CANAL_PAINEL_PEDIR_ESTADO = 'painel:pedir-estado';
const CANAL_PAINEL_COMANDO = 'painel:comando';
const CANAL_PAINEL_ESTADO = 'painel:estado';

// Três funções e nada mais. Nunca expõe ipcRenderer nem o evento.
contextBridge.exposeInMainWorld('painel', {
  pedirEstado: (): Promise<unknown> => ipcRenderer.invoke(CANAL_PAINEL_PEDIR_ESTADO),
  comando: (c: unknown): Promise<unknown> => ipcRenderer.invoke(CANAL_PAINEL_COMANDO, c),
  aoMudar: (cb: (estado: unknown) => void): void => {
    ipcRenderer.on(CANAL_PAINEL_ESTADO, (_evento, estado: unknown) => cb(estado));
  },
});
