// Preload da moldura de cada chat (sandboxed): só pode usar require('electron'), por isso os nomes
// dos canais ficam repetidos aqui. O teste test/janela-ipc.test.ts confere que batem com ipc.ts.
// A moldura nunca diz qual chat ela é: o processo principal sabe pelo remetente.
import { contextBridge, ipcRenderer } from 'electron';

const CANAL_MOLDURA_PEDIR_ESTADO = 'moldura:pedir-estado';
const CANAL_MOLDURA_COMANDO = 'moldura:comando';
const CANAL_MOLDURA_ESTADO = 'moldura:estado';

// Três funções e nada mais. Nunca expõe ipcRenderer nem o evento.
contextBridge.exposeInMainWorld('moldura', {
  pedirEstado: (): Promise<unknown> => ipcRenderer.invoke(CANAL_MOLDURA_PEDIR_ESTADO),
  comando: (c: unknown): Promise<unknown> => ipcRenderer.invoke(CANAL_MOLDURA_COMANDO, c),
  aoMudar: (cb: (estado: unknown) => void): void => {
    ipcRenderer.on(CANAL_MOLDURA_ESTADO, (_evento, estado: unknown) => cb(estado));
  },
});
