import type { Adaptador, Relogio } from './tipos';

export interface OpcoesVigia {
  intervaloMs: number;
  tempoMaximoMs: number;
  /** Quanto tempo o texto precisa ficar parado pra valer como "acabou". */
  estabilidadeMs: number;
}

export const OPCOES_PADRAO_VIGIA: OpcoesVigia = {
  intervaloMs: 1000,
  tempoMaximoMs: 300000,
  estabilidadeMs: 3000,
};

export type ComoTerminou = 'marca' | 'parou-sem-marca' | 'tempo-esgotado' | 'cancelado';

export interface FimDaResposta {
  readonly como: ComoTerminou;
  readonly texto: string | null;
  readonly duracaoMs: number;
  readonly ultimoErro: string | null;
}

/** Espera a IA de destino terminar de responder: pela marca, ou pelo plano B (parou de gerar e o texto estabilizou). */
export async function vigiarAteTerminar(p: {
  adaptador: Adaptador;
  terminou: (resposta: string) => boolean;
  respostaAntes: string | null;
  relogio: Relogio;
  opcoes?: Partial<OpcoesVigia>;
  cancelado?: () => boolean;
}): Promise<FimDaResposta> {
  const { adaptador, relogio } = p;
  const o = { ...OPCOES_PADRAO_VIGIA, ...p.opcoes };
  const inicio = relogio.agora();
  let ultimoTexto: string | null = null;
  let textoDesde = inicio;
  let ultimoErro: string | null = null;

  const fim = (como: ComoTerminou): FimDaResposta => ({
    como,
    texto: ultimoTexto,
    duracaoMs: relogio.agora() - inicio,
    ultimoErro,
  });

  for (;;) {
    if (p.cancelado?.()) return fim('cancelado');

    try {
      const resposta = await adaptador.lerUltimaResposta();
      const gerando = await adaptador.estaGerando();
      // Sem isso a resposta velha da conversa viraria "resultado". Ter visto "gerando" não basta:
      // o site pode mostrar o botão de parar e desistir sem criar resposta nova.
      const nova = resposta !== null && resposta !== p.respostaAntes;
      if (nova) {
        if (resposta !== ultimoTexto) {
          ultimoTexto = resposta;
          textoDesde = relogio.agora();
        }
        const estavel = relogio.agora() - textoDesde >= o.estabilidadeMs;
        if (p.terminou(resposta) && (!gerando || estavel)) return fim('marca');
        if (!gerando && estavel) return fim('parou-sem-marca');
      }
    } catch (e) {
      ultimoErro = e instanceof Error ? e.message : String(e);
    }

    if (relogio.agora() - inicio >= o.tempoMaximoMs) return fim('tempo-esgotado');
    await relogio.esperar(o.intervaloMs);
  }
}
