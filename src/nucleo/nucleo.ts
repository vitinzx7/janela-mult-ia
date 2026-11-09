// Orquestrador do núcleo: o Estado decide e devolve efeitos; aqui os efeitos são executados, os
// blocos do principal viram envios na fila e cada OK do Vitin vira escrita no chat de destino.
import { Estado } from './estado';
import { FilaDeAprovacao } from './fila';
import { acharBlocos, gerarMarca, removerPronto, terminouComMarca } from './marcas';
import * as textos from './textos';
import type {
  Adaptador,
  Efeito,
  EnvioPendente,
  FotoDoEstado,
  IaId,
  Modo,
  Relogio,
  Resultado,
} from './tipos';
import { vigiarAteTerminar, type OpcoesVigia } from './vigia';

type TipoMarca = 'pedido' | 'contexto' | 'pronto';
type SituacaoMarca = 'emitida' | 'gasta' | 'revogada';

interface RegistroDeMarca {
  readonly tipo: TipoMarca;
  readonly principal: IaId;
  readonly destino: IaId;
  situacao: SituacaoMarca;
}

export interface OpcoesNucleo {
  readonly relogio: Relogio;
  readonly opcoesVigia?: Partial<OpcoesVigia>;
  readonly sortear?: (max: number) => number;
  readonly gerarId?: () => string;
}

type EfeitoSemEspera = Exclude<Efeito, { readonly tipo: 'abrir-conversa-nova' }>;

const OK: Resultado<void> = { ok: true, valor: undefined };
const erro = (mensagem: string) => ({ ok: false, erro: mensagem }) as const;
const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class Nucleo {
  private readonly estado = new Estado();
  private readonly fila: FilaDeAprovacao;
  private readonly relogio: Relogio;
  private readonly opcoesVigia: Partial<OpcoesVigia> | undefined;
  private readonly sortear: ((max: number) => number) | undefined;
  private readonly adaptadores = new Map<IaId, Adaptador>();
  private readonly marcas = new Map<string, RegistroDeMarca>();
  /** Envio só sai da fila depois que o adaptador mandou; enquanto isso o id fica travado aqui. */
  private readonly enviando = new Set<string>();
  private readonly vigias = new Set<Promise<void>>();
  private readonly ouvintes = new Set<() => void>();

  constructor(opcoes: OpcoesNucleo) {
    this.relogio = opcoes.relogio;
    this.opcoesVigia = opcoes.opcoesVigia;
    this.sortear = opcoes.sortear;
    this.fila = new FilaDeAprovacao(opcoes.gerarId);
  }

  foto(): FotoDoEstado {
    return this.estado.foto();
  }

  pendentes(): readonly EnvioPendente[] {
    return this.fila.pendentes();
  }

  /** Avisa quando o estado ou a fila mudam. Devolve a função que cancela a inscrição. */
  inscrever(ouvinte: () => void): () => void {
    this.ouvintes.add(ouvinte);
    return () => {
      this.ouvintes.delete(ouvinte);
    };
  }

  /** Resolve quando nenhum vigia está rodando. */
  async ocioso(): Promise<void> {
    while (this.vigias.size > 0) await Promise.all(this.vigias);
  }

  async abrirPainel(adaptador: Adaptador): Promise<Resultado<void>> {
    const atual = this.adaptadores.get(adaptador.ia);
    if (atual !== undefined && atual !== adaptador) {
      return erro(`O painel de ${adaptador.ia} já está aberto com outro adaptador.`);
    }
    this.adaptadores.set(adaptador.ia, adaptador);
    return this.aplicar(this.estado.abrirPainel(adaptador.ia));
  }

  async fecharPainel(ia: IaId): Promise<Resultado<void>> {
    const r = await this.aplicar(this.estado.fecharPainel(ia));
    this.adaptadores.delete(ia);
    return r;
  }

  plugar(ia: IaId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.plugar(ia));
  }

  pausar(ia: IaId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.pausar(ia));
  }

  desconectar(ia: IaId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.desconectar(ia));
  }

  passarCracha(ia: IaId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.passarCracha(ia));
  }

  mudarModo(modo: Modo): Promise<Resultado<void>> {
    return this.aplicar(this.estado.mudarModo(modo));
  }

  /**
   * Procura blocos na última resposta de quem está com o crachá. Pedido só no delegar; contexto
   * também no comparar, porque é lá que o plug pede "tudo".
   */
  async varrerPrincipal(): Promise<void> {
    const principal = this.estado.foto().cracha;
    if (principal === null || !this.estado.podeRepassar(principal)) return;
    const adaptador = this.adaptadores.get(principal);
    if (adaptador === undefined) return;
    let resposta: string | null;
    try {
      if (await adaptador.estaGerando()) return;
      resposta = await adaptador.lerUltimaResposta();
    } catch {
      // Leitura que falha fica pra próxima varredura; a saúde do adaptador aparece no semáforo.
      return;
    }
    if (resposta === null) return;

    // As leituras deram tempo pro crachá, o plug ou o modo mudarem.
    const foto = this.estado.foto();
    if (foto.cracha !== principal || !this.estado.podeRepassar(principal)) return;
    const aceitos: readonly TipoMarca[] = foto.modo === 'delegar' ? ['pedido', 'contexto'] : ['contexto'];
    const validas = new Set<string>();
    for (const [marca, r] of this.marcas) {
      if (r.principal === principal && r.situacao === 'emitida' && aceitos.includes(r.tipo)) {
        validas.add(marca);
      }
    }

    const blocos = acharBlocos(resposta, validas);
    for (const bloco of blocos) {
      const registro = this.marcas.get(bloco.marca);
      if (registro === undefined) continue;
      registro.situacao = 'gasta';
      if (registro.tipo === 'pedido') {
        const codigoPronto = this.emitirMarca('pronto', principal, registro.destino);
        this.fila.adicionar({
          tipo: 'pedido',
          destino: registro.destino,
          origem: principal,
          texto: textos.pedido({ de: principal, conteudo: bloco.conteudo, codigoPronto }),
          marca: codigoPronto,
        });
      } else {
        this.fila.adicionar({
          tipo: 'contexto',
          destino: registro.destino,
          origem: principal,
          texto: textos.contexto({ de: principal, conteudo: bloco.conteudo }),
          marca: bloco.marca,
        });
      }
    }
    if (blocos.length > 0) this.avisar();
  }

  async aprovar(id: string): Promise<Resultado<void>> {
    const envio = this.fila.pegar(id);
    if (envio === undefined) return erro('Esse envio não está na fila.');
    if (this.enviando.has(id)) return erro('Esse envio já está sendo mandado.');
    const adaptador = this.adaptadores.get(envio.destino);
    if (!this.estado.podeRepassar(envio.destino) || adaptador === undefined) {
      return erro(`${envio.destino} não está plugado; o envio continua na fila.`);
    }
    // Pausar "para de repassar" nos dois sentidos: também não sai nada que veio de quem está pausado.
    if (envio.origem !== null && !this.estado.podeRepassar(envio.origem)) {
      return erro(`${envio.origem} está pausado ou saiu; o envio continua na fila.`);
    }

    this.enviando.add(id);
    let respostaAntes: string | null;
    try {
      respostaAntes = await adaptador.lerUltimaResposta();
      await adaptador.escrever(envio.texto);
      await adaptador.enviar();
    } catch (e) {
      const ficou = this.fila.pegar(id) === undefined ? '' : ' O envio continua na fila.';
      return erro(`Não consegui mandar pra ${envio.destino}: ${mensagemDe(e)}.${ficou}`);
    } finally {
      this.enviando.delete(id);
    }

    this.fila.remover(id);
    if (envio.tipo === 'pedido' && envio.marca !== null) {
      this.vigiar(envio.marca, adaptador, respostaAntes);
    }
    this.avisar();
    return OK;
  }

  rejeitar(id: string): Resultado<void> {
    if (this.enviando.has(id)) return erro('Esse envio está sendo mandado agora.');
    const envio = this.fila.remover(id);
    if (envio === undefined) return erro('Esse envio não está na fila.');
    if (envio.tipo === 'pedido' || envio.tipo === 'resultado') {
      // Recusado, o principal fica sem código válido pra esse destino: vai um novo, que também pode ser recusado.
      const principal = envio.tipo === 'pedido' ? envio.origem : envio.destino;
      const alvo = envio.tipo === 'pedido' ? envio.destino : envio.origem;
      if (principal !== null && alvo !== null) {
        const codigoNovo = this.emitirMarca('pedido', principal, alvo);
        this.fila.adicionar({
          tipo: 'instrucao',
          destino: principal,
          origem: null,
          texto: textos.recusado({ tipo: envio.tipo, alvo, codigoNovo }),
          marca: null,
        });
      }
    }
    this.avisar();
    return OK;
  }

  /** O Vitin digitou: já é o OK dele, então vai direto, sem fila. */
  async compararEnviar(texto: string): Promise<Resultado<IaId[]>> {
    if (this.estado.foto().modo !== 'comparar') return erro('Isso só funciona no modo comparar.');
    if (texto.trim() === '') return erro('Texto vazio.');
    const destinatarios = this.estado.destinatariosDoComparar();
    if (destinatarios.length === 0) return erro('Nenhuma IA plugada pra receber.');

    const falhas: string[] = [];
    await Promise.all(
      destinatarios.map(async (ia) => {
        try {
          const adaptador = this.adaptadores.get(ia);
          if (adaptador === undefined) throw new Error('painel sem adaptador');
          await adaptador.escrever(texto);
          await adaptador.enviar();
        } catch (e) {
          falhas.push(`${ia}: ${mensagemDe(e)}`);
        }
      }),
    );
    if (falhas.length > 0) return erro(`Não chegou em todas (${falhas.join('; ')}).`);
    return { ok: true, valor: destinatarios };
  }

  private async aplicar(decisao: Resultado<readonly Efeito[]>): Promise<Resultado<void>> {
    if (!decisao.ok) return decisao;
    try {
      for (const efeito of decisao.valor) {
        // Só a conversa nova espera o site. O resto roda sem await, então descartar e revogar
        // acontecem juntos, sem varredura nem vigia no meio.
        if (efeito.tipo === 'abrir-conversa-nova') await this.abrirConversaNova(efeito.ia);
        else this.executar(efeito);
      }
      return OK;
    } catch (e) {
      return erro(mensagemDe(e));
    } finally {
      this.avisar();
    }
  }

  private async abrirConversaNova(ia: IaId): Promise<void> {
    try {
      const adaptador = this.adaptadores.get(ia);
      if (adaptador === undefined) throw new Error('painel sem adaptador');
      await adaptador.abrirConversaNova();
    } catch (e) {
      // Plug sem conversa nova não vale: volta a desplugado e a próxima tentativa abre conversa de novo.
      const volta = this.estado.desconectar(ia);
      if (volta.ok) {
        for (const efeito of volta.valor) if (efeito.tipo !== 'abrir-conversa-nova') this.executar(efeito);
      }
      throw new Error(`Não consegui abrir conversa nova em ${ia}: ${mensagemDe(e)}`);
    }
  }

  private executar(efeito: EfeitoSemEspera): void {
    switch (efeito.tipo) {
      case 'instruir-principal':
        this.instruir(efeito.ia);
        return;
      case 'pedir-contexto-de-entrada':
        this.pedirContexto(efeito.de, efeito.para, efeito.quanto);
        return;
      case 'revogar-marcas':
        this.revogar(efeito.envolvendo);
        return;
      case 'descartar-envios':
        this.fila.descartarEnvolvendo(efeito.envolvendo);
        return;
      default:
        return efeito satisfies never;
    }
  }

  private instruir(principal: IaId): void {
    const codigos = this.estado
      .destinosDeDelegacao()
      .map((ia) => ({ ia, codigo: this.emitirMarca('pedido', principal, ia) }));
    this.fila.adicionar({
      tipo: 'instrucao',
      destino: principal,
      origem: null,
      texto: textos.instrucao(codigos),
      marca: null,
    });
  }

  private pedirContexto(de: IaId, para: IaId, quanto: 'tudo' | 'necessario'): void {
    // A conversa nova foi esperada antes deste efeito; nesse meio-tempo o crachá ou o plug podem ter mudado.
    const foto = this.estado.foto();
    if (foto.cracha !== de || !this.estado.podeRepassar(de) || !this.estado.podeRepassar(para)) return;
    const codigoContexto = this.emitirMarca('contexto', de, para);
    const codigoPedido = this.emitirMarca('pedido', de, para);
    this.fila.adicionar({
      tipo: 'pedir-contexto',
      destino: de,
      origem: null,
      texto: textos.pedirContexto({ para, quanto, codigoContexto, codigoPedido }),
      marca: null,
    });
  }

  /** O vigia de cada pedido lê a situação da marca de pronto, então revogar aqui já o cancela. */
  private revogar(ia: IaId): void {
    for (const registro of this.marcas.values()) {
      if (registro.situacao === 'emitida' && (registro.principal === ia || registro.destino === ia)) {
        registro.situacao = 'revogada';
      }
    }
  }

  private emitirMarca(tipo: TipoMarca, principal: IaId, destino: IaId): string {
    const marca = gerarMarca(new Set(this.marcas.keys()), this.sortear);
    this.marcas.set(marca, { tipo, principal, destino, situacao: 'emitida' });
    return marca;
  }

  private vigiar(codigoPronto: string, adaptador: Adaptador, respostaAntes: string | null): void {
    const registro = this.marcas.get(codigoPronto);
    if (registro === undefined) return;
    const tarefa = this.esperarResultado(codigoPronto, registro, adaptador, respostaAntes);
    const acompanhada = tarefa.finally(() => this.vigias.delete(acompanhada));
    // Quem espera em ocioso() vê o erro; sem este catch ele viraria rejeição não tratada.
    acompanhada.catch(() => undefined);
    this.vigias.add(acompanhada);
  }

  private async esperarResultado(
    codigoPronto: string,
    registro: RegistroDeMarca,
    adaptador: Adaptador,
    respostaAntes: string | null,
  ): Promise<void> {
    const fim = await vigiarAteTerminar({
      adaptador,
      terminou: (r) => terminouComMarca(r, codigoPronto),
      respostaAntes,
      relogio: this.relogio,
      opcoes: this.opcoesVigia,
      cancelado: () => registro.situacao === 'revogada',
    });
    // A revogação pode chegar entre a última checagem do vigia e o fim dele.
    if (fim.como === 'cancelado' || registro.situacao !== 'emitida') return;
    registro.situacao = 'gasta';
    const codigoNovo = this.emitirMarca('pedido', registro.principal, registro.destino);
    this.fila.adicionar({
      tipo: 'resultado',
      destino: registro.principal,
      origem: registro.destino,
      texto: textos.resultado({
        de: registro.destino,
        como: fim.como,
        texto: fim.texto === null ? null : removerPronto(fim.texto, codigoPronto),
        codigoNovo,
      }),
      marca: codigoPronto,
    });
    this.avisar();
  }

  private avisar(): void {
    for (const ouvinte of [...this.ouvintes]) {
      try {
        ouvinte();
      } catch {
        // Defeito num ouvinte da interface não pode interromper um fluxo do núcleo no meio.
      }
    }
  }
}
