// Preload da barra (sandboxed): só pode usar require('electron'), por isso os nomes dos canais
// ficam repetidos aqui. O teste test/janela-ipc.test.ts confere que batem com ipc.ts.
import { contextBridge, ipcRenderer } from 'electron';

const CANAL_PEDIR_ESTADO = 'janela:pedir-estado';
const CANAL_COMANDO = 'janela:comando';
const CANAL_ESTADO = 'janela:estado';

// Três funções e nada mais. Nunca expõe ipcRenderer nem o evento.
contextBridge.exposeInMainWorld('janela', {
  pedirEstado: (): Promise<unknown> => ipcRenderer.invoke(CANAL_PEDIR_ESTADO),
  comando: (c: unknown): Promise<unknown> => ipcRenderer.invoke(CANAL_COMANDO, c),
  aoMudar: (cb: (estado: unknown) => void): void => {
    ipcRenderer.on(CANAL_ESTADO, (_evento, estado: unknown) => cb(estado));
  },
});
