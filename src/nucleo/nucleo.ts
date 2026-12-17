// Orquestrador do núcleo: o Estado decide e devolve efeitos; aqui os efeitos são executados, os
// blocos de cada mestre viram envios na fila e cada OK do Vitin vira escrita no chat de destino.
// Na memória única, as trocas de cada chat são guardadas e o que falta vai anexado no chat clicado.
import { randomUUID } from 'node:crypto';
import { Coordenacao, type OpcoesCoordenacao } from './coordenacao';
import { estimarTokens } from './custo';
import { Estado } from './estado';
import { FilaDeAprovacao } from './fila';
import { acharBlocos, gerarMarca, removerPronto, terminouComMarca } from './marcas';
import { emTrocas, Memoria, ObservadorDeTrocas, type Leitura, type Troca } from './memoria';
import { type Decisao, type DecisaoRegistrada, RegistroDeDecisoes } from './registro';
import * as textos from './textos';
import type {
  Adaptador,
  ChatId,
  Efeito,
  EnvioPendente,
  FotoDoEstado,
  MensagemDaConversa,
  Modo,
  ModoDoGrupo,
  Relogio,
  Resultado,
} from './tipos';
import { ehEnvioDaV2 } from './tipos';
import { vigiarAteTerminar, type OpcoesVigia } from './vigia';

type TipoMarca = 'pedido' | 'contexto' | 'pronto';
type SituacaoMarca = 'emitida' | 'gasta' | 'revogada';

interface RegistroDeMarca {
  readonly tipo: TipoMarca;
  /** O mestre que pediu. */
  readonly principal: ChatId;
  /** O chat a quem o pedido (ou o contexto) vai. */
  readonly destino: ChatId;
  situacao: SituacaoMarca;
}

export interface OpcoesNucleo {
  readonly relogio: Relogio;
  readonly opcoesVigia?: Partial<OpcoesVigia>;
  readonly sortear?: (max: number) => number;
  readonly gerarId?: () => string;
  /** O que vai no nome de cada arquivo da memória única (memoria-<isto>.txt); tem que mudar a cada um. */
  readonly sufixoDeArquivo?: () => string;
  /** A v2: tarefas, fila de tarefas e coordenador. */
  readonly coordenacao?: OpcoesCoordenacao;
}

/** O que foi anexado no chat clicado: quantas trocas e os tokens estimados (0 trocas = nada a anexar). */
export interface AnexoDaMemoria {
  readonly trocas: number;
  readonly tokens: number;
}

const NADA_A_ANEXAR: Resultado<AnexoDaMemoria> = { ok: true, valor: { trocas: 0, tokens: 0 } };

/** O chat completo lido da página: o texto (pra colar) e quantas trocas tem. */
export interface ChatCompleto {
  readonly trocas: number;
  readonly texto: string;
}

/** O que a leitura do chat completo fez: quantas trocas leu e, em memória única, quantas entraram na memória. */
export interface ChatCompletoLido extends ChatCompleto {
  /** null quando o chat não está em memória única (aí nada vai pra memória). */
  readonly novasNaMemoria: number | null;
}

/** A memória guardada de um grupo, pra o Vitin conferir sem abrir o arquivo no site. */
export interface MemoriaDoGrupo {
  readonly trocas: number;
  /** O texto que o histórico inteiro levaria (vazio se não tem nada guardado). */
  readonly texto: string;
}

/** O que a varredura anexou sozinha no chat em foco (ou por que não conseguiu), pra janela avisar. */
export interface AnexoDaVarredura {
  readonly chat: ChatId;
  readonly resultado: Resultado<AnexoDaMemoria>;
}

type EfeitoSemEspera = Exclude<Efeito, { readonly tipo: 'abrir-conversa-nova' }>;
type Efeitos = readonly Efeito[];

const OK: Resultado<void> = { ok: true, valor: undefined };
const erro = (mensagem: string) => ({ ok: false, erro: mensagem }) as const;
const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class Nucleo {
  private readonly estado = new Estado();
  private readonly fila: FilaDeAprovacao;
  private readonly relogio: Relogio;
  private readonly opcoesVigia: Partial<OpcoesVigia> | undefined;
  private readonly sortear: ((max: number) => number) | undefined;
  private readonly adaptadores = new Map<ChatId, Adaptador>();
  /** O nome de cada chat na mesa ("Claude 1"): é como as IAs se chamam nos textos. */
  private readonly nomes = new Map<ChatId, string>();
  private readonly marcas = new Map<string, RegistroDeMarca>();
  /** Envio só sai da fila depois que o adaptador mandou; enquanto isso o id fica travado aqui. */
  private readonly enviando = new Set<string>();
  private readonly vigias = new Set<Promise<void>>();
  private readonly ouvintes = new Set<() => void>();
  private readonly memoria = new Memoria();
  private readonly observador = new ObservadorDeTrocas();
  /** Os chats que a varredura da memória está olhando (pra esquecer quem saiu da memória única). */
  private readonly observados = new Set<ChatId>();
  /** Um anexo por vez em cada chat: clique repetido enquanto anexa não anexa de novo. */
  private readonly anexando = new Set<ChatId>();
  /** O último chat que o Vitin clicou: troca que termina em outro chat do grupo vai anexada nele. */
  private focado: ChatId | null = null;
  /** O último chat completo lido de cada chat, pra copiar de novo sem ler tudo outra vez. */
  private readonly chatsCompletos = new Map<ChatId, ChatCompleto>();
  private readonly sufixoDeArquivo: () => string;
  /** O que o Vitin aprovou e recusou na Aprovação. Quem escreve é a janela (v2: vai pro coordenador). */
  private readonly registro = new RegistroDeDecisoes();
  /** As marcas que a v2 emitiu (boletins, coordenador): nenhuma marca se repete, nem entre o delegar e a v2. */
  private readonly marcasDaV2 = new Set<string>();
  /**
   * A v2: tarefas, fila de tarefas, boletins e coordenador. Os envios dela passam pela mesma Aprovação; quem
   * os põe na fila é ela, pela porta que o núcleo dá.
   */
  readonly coordenacao: Coordenacao;

  constructor(opcoes: OpcoesNucleo) {
    this.relogio = opcoes.relogio;
    this.opcoesVigia = opcoes.opcoesVigia;
    this.sortear = opcoes.sortear;
    this.fila = new FilaDeAprovacao(opcoes.gerarId);
    this.sufixoDeArquivo = opcoes.sufixoDeArquivo ?? (() => randomUUID().slice(0, 8));
    this.coordenacao = new Coordenacao(
      {
        relogio: this.relogio,
        adaptador: (chat) => (this.estado.aberto(chat) ? this.adaptadores.get(chat) : undefined),
        nome: (chat) => this.nome(chat),
        enfileirar: (dados) => this.fila.adicionar(dados),
        tirarDaFila: (id) => {
          if (!this.enviando.has(id)) this.fila.remover(id);
        },
        marcaNova: () => {
          const marca = gerarMarca(new Set([...this.marcas.keys(), ...this.marcasDaV2]), this.sortear);
          this.marcasDaV2.add(marca);
          return marca;
        },
        avisar: () => this.avisar(),
        registro: this.registro,
        temLinha: (chat) => this.estado.foto().linhas.some((l) => l.a === chat || l.b === chat),
        sufixoDeArquivo: () => this.sufixoDeArquivo(),
        ...(opcoes.opcoesVigia === undefined ? {} : { opcoesVigia: opcoes.opcoesVigia }),
      },
      opcoes.coordenacao,
    );
  }

  foto(): FotoDoEstado {
    return this.estado.foto();
  }

  pendentes(): readonly EnvioPendente[] {
    return this.fila.pendentes();
  }

  nome(id: ChatId): string {
    return this.nomes.get(id) ?? id;
  }

  /** O registro de decisões: cada envio aprovado (e mandado) ou recusado, do primeiro ao último. */
  decisoes(): readonly DecisaoRegistrada[] {
    return this.registro.todas();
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
    await this.coordenacao.ocioso();
  }

  async abrirChat(id: ChatId, nome: string, adaptador: Adaptador): Promise<Resultado<void>> {
    const atual = this.adaptadores.get(id);
    if (atual !== undefined && atual !== adaptador) return erro(`O chat ${id} já está aberto com outro adaptador.`);
    this.adaptadores.set(id, adaptador);
    this.nomes.set(id, nome);
    return this.aplicar(this.estado.abrirChat(id));
  }

  async fecharChat(id: ChatId): Promise<Resultado<void>> {
    const r = await this.aplicar(this.estado.fecharChat(id));
    this.coordenacao.chatFechou(id);
    this.adaptadores.delete(id);
    this.memoria.esquecer(id);
    this.observador.esquecer(id);
    this.observados.delete(id);
    this.chatsCompletos.delete(id);
    if (this.focado === id) this.focado = null;
    return r;
  }

  /** `de` é de onde a linha saiu: se os dois grupos têm mestre, fica o de `de`. */
  async ligar(de: ChatId, para: ChatId): Promise<Resultado<void>> {
    // Decidido pelo Vitin (17/12): chat de tarefa e o coordenador ficam fora das linhas e dos grupos.
    for (const id of [de, para]) {
      if (this.coordenacao.foraDasLinhas(id))
        return erro(`${this.nome(id)} é ${this.coordenacao.papel(id)}: fica fora das linhas.`);
    }
    // Linha sem a conversa nova de quem entrou não vale: desfaz e a próxima tentativa abre de novo.
    return this.aplicar(this.estado.ligar(de, para), () => this.estado.desligar(de, para));
  }

  pausarLinha(a: ChatId, b: ChatId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.pausarLinha(a, b));
  }

  retomarLinha(a: ChatId, b: ChatId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.retomarLinha(a, b));
  }

  desligar(a: ChatId, b: ChatId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.desligar(a, b));
  }

  passarCracha(id: ChatId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.passarCracha(id));
  }

  mudarModo(modo: Modo): Promise<Resultado<void>> {
    return this.aplicar(this.estado.mudarModo(modo));
  }

  /** Pra quem o comparar manda agora: quem tem linha ativa, fora quem está em memória única. */
  destinatariosDoComparar(): ChatId[] {
    return this.estado.destinatariosDoComparar();
  }

  /** Modo agente: o mestre do grupo escreve pra esse chat o contexto de entrada (o pedido vai pra fila). */
  passarContexto(id: ChatId): Promise<Resultado<void>> {
    return this.aplicar(this.estado.passarContexto(id));
  }

  podePassarContexto(id: ChatId): boolean {
    return this.estado.podePassarContexto(id);
  }

  /** Muda o modo do grupo do chat (agente ou memória única). */
  mudarModoDoGrupo(id: ChatId, modo: ModoDoGrupo): Promise<Resultado<void>> {
    return this.aplicar(this.estado.mudarModoDoGrupo(id, modo));
  }

  /**
   * O que está na tela agora não é troca do Vitin (ex.: o teste dos adaptadores mandou uma mensagem):
   * a próxima olhada da memória única vira o ponto de partida de cada chat.
   */
  ignorarTelaAtual(): void {
    for (const id of this.observados) this.observador.esquecer(id);
  }

  /** A memória guardada do grupo do chat (null se o grupo não está em memória única). */
  memoriaDoGrupo(id: ChatId): MemoriaDoGrupo | null {
    if (!this.estado.emMemoriaUnica(id)) return null;
    const trocas = this.memoria.todas(this.chatsDoGrupo(id));
    const texto =
      trocas.length === 0
        ? ''
        : textos.memoria(
            trocas.map((t) => ({ de: this.nome(t.chat), pergunta: t.pergunta, resposta: t.resposta })),
            'inteiro',
          );
    return { trocas: trocas.length, texto };
  }

  /**
   * Apaga a memória do grupo do chat: as trocas guardadas e o que cada chat dele já tinha recebido. É pra
   * começar outro contexto; o próximo anexo começa do zero. Devolve quantas trocas foram apagadas.
   */
  limparMemoriaDoGrupo(id: ChatId): Resultado<number> {
    if (!this.estado.emMemoriaUnica(id)) return erro(`${this.nome(id)} não está num grupo de memória única.`);
    const apagadas = this.memoria.limpar(this.chatsDoGrupo(id));
    this.avisar();
    return { ok: true, valor: apagadas };
  }

  /**
   * Chat completo: lê da página a conversa aberta no chat, inteira, e guarda o texto pra copiar (o jeito
   * manual; copiar de novo não lê outra vez). Se o chat está em memória única, as trocas também entram na
   * memória do grupo, como dele (ler de novo não repete o que já estava guardado).
   */
  async lerChatCompleto(id: ChatId): Promise<Resultado<ChatCompletoLido>> {
    const adaptador = this.adaptadores.get(id);
    if (adaptador === undefined) return erro(`${this.nome(id)} está fechado.`);
    let mensagens: readonly MensagemDaConversa[];
    try {
      mensagens = await adaptador.lerConversa();
    } catch (e) {
      return erro(`Não consegui ler a conversa de ${this.nome(id)}: ${mensagemDe(e)}`);
    }
    // A leitura demora: nesse meio-tempo o chat pode ter fechado ou saído (ou entrado) da memória única.
    if (!this.estado.aberto(id)) return erro(`${this.nome(id)} fechou enquanto eu lia a conversa.`);
    const trocas = emTrocas(mensagens);
    const lido: ChatCompleto = { trocas: trocas.length, texto: textos.chatCompleto(this.nome(id), trocas) };
    this.chatsCompletos.set(id, lido);
    const novasNaMemoria = this.estado.emMemoriaUnica(id) ? this.memoria.importar(id, trocas) : null;
    this.avisar();
    return { ok: true, valor: { ...lido, novasNaMemoria } };
  }

  /** O último chat completo lido desse chat (pra copiar de novo), ou null se ainda não leu. */
  ultimoChatCompleto(id: ChatId): ChatCompleto | null {
    return this.chatsCompletos.get(id) ?? null;
  }

  /** Quantas trocas a memória única guarda agora (de todos os chats). */
  trocasGuardadas(): number {
    return this.memoria.tamanho;
  }

  /** Quantas dessas foram guardadas sem a mensagem do Vitin (o adaptador não conseguiu ler). */
  trocasSemPergunta(): number {
    return this.memoria.semPergunta;
  }

  /**
   * Olha cada chat em memória única e guarda a troca que terminou (a mensagem do Vitin e a resposta).
   * A janela chama de tempos em tempos, como a varredura dos mestres. Se guardou alguma, anexa o que
   * falta no chat em foco: o Vitin pode ter clicado nele antes de a troca terminar.
   */
  async varrerMemoria(): Promise<readonly AnexoDaVarredura[]> {
    let guardou = false;
    const emMemoria = new Set(this.estado.chatsEmMemoriaUnica());
    for (const id of [...this.observados]) {
      if (emMemoria.has(id)) continue;
      // Saiu da memória única: se voltar, recomeça do zero (o que foi conversado fora do modo não entra).
      this.observador.esquecer(id);
      this.observados.delete(id);
    }
    for (const id of emMemoria) {
      const adaptador = this.adaptadores.get(id);
      if (adaptador === undefined) continue;
      this.observados.add(id);
      let leitura: Leitura;
      try {
        const gerando = await adaptador.estaGerando();
        const conversa = adaptador.conversaAtual();
        leitura = gerando
          ? { gerando, pergunta: null, resposta: null, conversa }
          : {
              gerando,
              resposta: await adaptador.lerUltimaResposta(),
              pergunta: await adaptador.lerUltimaPergunta(),
              conversa,
            };
      } catch {
        // Leitura que falha fica pra próxima varredura; a saúde do adaptador aparece no semáforo.
        continue;
      }
      // As leituras deram tempo pro chat sair do modo ou fechar.
      if (!this.estado.emMemoriaUnica(id) || !this.observados.has(id)) continue;
      const nova = this.observador.observar(id, leitura, this.relogio.agora());
      if (nova === null) continue;
      this.memoria.registrar(id, nova.pergunta, nova.resposta);
      guardou = true;
      this.avisar();
    }
    if (!guardou || this.focado === null) return [];
    const chat = this.focado;
    const resultado = await this.anexarOQueFalta(chat);
    return !resultado.ok || resultado.valor.trocas > 0 ? [{ chat, resultado }] : [];
  }

  /**
   * O Vitin clicou no chat. Se ele está em memória única e falta alguma troca dos chats que ele alcança
   * por linha ativa, a janela anexa o arquivo da memória na caixa dele, sem enviar. Quem envia é o Vitin.
   */
  chatFocado(id: ChatId): Promise<Resultado<AnexoDaMemoria>> {
    this.focado = id;
    return this.anexarOQueFalta(id);
  }

  private async anexarOQueFalta(id: ChatId): Promise<Resultado<AnexoDaMemoria>> {
    if (!this.estado.emMemoriaUnica(id) || this.anexando.has(id)) return NADA_A_ANEXAR;
    const adaptador = this.adaptadores.get(id);
    if (adaptador === undefined) return NADA_A_ANEXAR;
    const faltam = this.memoria.faltam(id, this.estado.alcancaveisPorLinhaAtiva(id));
    if (faltam.length === 0) return NADA_A_ANEXAR;
    return this.anexarTrocas(id, adaptador, faltam, { parte: this.memoria.proximaParte(id) });
  }

  /**
   * Receber memória inteira (da memória pro chat): anexa no chat tudo o que o grupo guardou, inclusive as
   * trocas dele, sem enviar. É pra quando o Vitin abre conversa nova num chat do grupo ou a IA se perde.
   * Depois disso, volta a ir só o que falta.
   */
  async receberMemoriaInteira(id: ChatId): Promise<Resultado<AnexoDaMemoria>> {
    if (!this.estado.emMemoriaUnica(id)) return erro(`${this.nome(id)} não está num grupo de memória única.`);
    if (this.anexando.has(id)) return erro(`Ainda estou anexando em ${this.nome(id)}; tente de novo em seguida.`);
    const adaptador = this.adaptadores.get(id);
    if (adaptador === undefined) return erro(`${this.nome(id)} está fechado.`);
    const trocas = this.memoria.todas([id, ...this.estado.alcancaveisPorLinhaAtiva(id)]);
    if (trocas.length === 0) return NADA_A_ANEXAR;
    return this.anexarTrocas(id, adaptador, trocas, 'inteiro');
  }

  private async anexarTrocas(
    id: ChatId,
    adaptador: Adaptador,
    trocas: readonly Troca[],
    como: textos.ComoVaiAMemoria,
  ): Promise<Resultado<AnexoDaMemoria>> {
    const conteudo = textos.memoria(
      trocas.map((t) => ({ de: this.nome(t.chat), pergunta: t.pergunta, resposta: t.resposta })),
      como,
    );
    this.anexando.add(id);
    try {
      await adaptador.anexar({ nome: `memoria-${this.sufixoDeArquivo()}.txt`, conteudo });
    } catch (e) {
      // Nada é marcado: o próximo clique tenta de novo.
      return erro(`Não consegui anexar a memória em ${this.nome(id)}: ${mensagemDe(e)}`);
    } finally {
      this.anexando.delete(id);
    }
    this.memoria.anexou(
      id,
      trocas.map((t) => t.id),
      como === 'inteiro',
    );
    this.avisar();
    return { ok: true, valor: { trocas: trocas.length, tokens: estimarTokens(conteudo) } };
  }

  /** Procura blocos na última resposta do mestre de cada grupo. */
  async varrerMestres(): Promise<void> {
    for (const mestre of this.estado.todosOsMestres()) await this.varrer(mestre);
  }

  /**
   * Procura blocos na última resposta de um mestre. Pedido só no delegar; contexto também no
   * comparar, porque é lá que ligar alguém pede "tudo".
   */
  private async varrer(mestre: ChatId): Promise<void> {
    const adaptador = this.adaptadores.get(mestre);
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

    // As leituras deram tempo pro crachá, as linhas ou o modo mudarem.
    if (!this.estado.ehMestre(mestre)) return;
    const aceitos: readonly TipoMarca[] = this.estado.foto().modo === 'delegar' ? ['pedido', 'contexto'] : ['contexto'];
    const validas = new Set<string>();
    for (const [marca, r] of this.marcas) {
      if (r.principal === mestre && r.situacao === 'emitida' && aceitos.includes(r.tipo)) validas.add(marca);
    }

    const blocos = acharBlocos(resposta, validas);
    for (const bloco of blocos) {
      const registro = this.marcas.get(bloco.marca);
      if (registro === undefined) continue;
      registro.situacao = 'gasta';
      if (registro.tipo === 'pedido') {
        const codigoPronto = this.emitirMarca('pronto', mestre, registro.destino);
        this.fila.adicionar({
          tipo: 'pedido',
          destino: registro.destino,
          origem: mestre,
          sobre: null,
          texto: textos.pedido({ de: this.nome(mestre), conteudo: bloco.conteudo, codigoPronto }),
          marca: codigoPronto,
        });
      } else {
        this.fila.adicionar({
          tipo: 'contexto',
          destino: registro.destino,
          origem: mestre,
          sobre: null,
          texto: textos.contexto({ de: this.nome(mestre), conteudo: bloco.conteudo }),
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
    if (ehEnvioDaV2(envio.tipo)) return this.aprovarDaV2(envio);
    const adaptador = this.adaptadores.get(envio.destino);
    if (!this.estado.aberto(envio.destino) || adaptador === undefined) {
      return erro(`${this.nome(envio.destino)} está fechado; o envio continua na fila.`);
    }
    // Entre dois chats, só passa por linha ativa: pausar para de repassar nos dois sentidos.
    if (envio.origem !== null && !this.estado.linhaAtiva(envio.origem, envio.destino)) {
      return erro(
        `A linha entre ${this.nome(envio.origem)} e ${this.nome(envio.destino)} está pausada; o envio continua na fila.`,
      );
    }

    this.enviando.add(id);
    let respostaAntes: string | null;
    try {
      respostaAntes = await adaptador.lerUltimaResposta();
      await adaptador.escrever(envio.texto);
      await adaptador.enviar();
    } catch (e) {
      const ficou = this.fila.pegar(id) === undefined ? '' : ' O envio continua na fila.';
      return erro(`Não consegui mandar pra ${this.nome(envio.destino)}: ${mensagemDe(e)}.${ficou}`);
    } finally {
      this.enviando.delete(id);
    }

    this.fila.remover(id);
    this.anotar('aprovado', envio);
    if (envio.tipo === 'pedido' && envio.marca !== null) {
      this.vigiar(envio.marca, adaptador, respostaAntes);
    }
    this.avisar();
    return OK;
  }

  /** Os envios da v2 fazem o que a coordenação diz (enviar, anexar ou criar tarefa); o registro anota igual. */
  private async aprovarDaV2(envio: EnvioPendente): Promise<Resultado<void>> {
    // Antes: depois de aprovado, a coordenação já esqueceu de quem era o envio.
    const oQue = this.descrever(envio);
    this.enviando.add(envio.id);
    let r: Resultado<void>;
    try {
      r = await this.coordenacao.aprovar(envio);
    } finally {
      this.enviando.delete(envio.id);
    }
    if (!r.ok) return r;
    this.fila.remover(envio.id);
    this.coordenacao.decisaoAnotada(envio, this.registro.anotar('aprovado', oQue, this.relogio.agora()).numero);
    this.avisar();
    return OK;
  }

  rejeitar(id: string): Resultado<void> {
    if (this.enviando.has(id)) return erro('Esse envio está sendo mandado agora.');
    const envio = this.fila.remover(id);
    if (envio === undefined) return erro('Esse envio não está na fila.');
    const anotada = this.anotar('recusado', envio);
    if (ehEnvioDaV2(envio.tipo)) {
      this.coordenacao.decisaoAnotada(envio, anotada.numero);
      this.coordenacao.recusado(envio);
    } else if (envio.tipo === 'pedido' || envio.tipo === 'resultado') {
      // Recusado, o mestre fica sem código válido pra esse destino: vai um novo, que também pode ser recusado.
      const mestre = envio.tipo === 'pedido' ? envio.origem : envio.destino;
      const alvo = envio.tipo === 'pedido' ? envio.destino : envio.origem;
      if (mestre !== null && alvo !== null) {
        const codigoNovo = this.emitirMarca('pedido', mestre, alvo);
        this.fila.adicionar({
          tipo: 'instrucao',
          destino: mestre,
          origem: null,
          sobre: alvo,
          texto: textos.recusado({ tipo: envio.tipo, alvo: this.nome(alvo), codigoNovo }),
          marca: null,
        });
      }
    }
    this.avisar();
    return OK;
  }

  /** O Vitin digitou: já é o OK dele, então vai direto, sem fila. */
  async compararEnviar(texto: string): Promise<Resultado<ChatId[]>> {
    if (this.estado.foto().modo !== 'comparar') return erro('Isso só funciona no modo comparar.');
    if (texto.trim() === '') return erro('Texto vazio.');
    const destinatarios = this.estado.destinatariosDoComparar();
    if (destinatarios.length === 0) return erro('Nenhum chat ligado pra receber.');

    const falhas: string[] = [];
    await Promise.all(
      destinatarios.map(async (id) => {
        try {
          const adaptador = this.adaptadores.get(id);
          if (adaptador === undefined) throw new Error('chat sem adaptador');
          await adaptador.escrever(texto);
          await adaptador.enviar();
        } catch (e) {
          falhas.push(`${this.nome(id)}: ${mensagemDe(e)}`);
        }
      }),
    );
    if (falhas.length > 0) return erro(`Não chegou em todos (${falhas.join('; ')}).`);
    return { ok: true, valor: destinatarios };
  }

  private async aplicar(decisao: Resultado<Efeitos>, desfazer?: () => Resultado<Efeitos>): Promise<Resultado<void>> {
    if (!decisao.ok) return decisao;
    try {
      for (const efeito of decisao.valor) {
        // Só a conversa nova espera o site. O resto roda sem await, então descartar e revogar
        // acontecem juntos, sem varredura nem vigia no meio.
        if (efeito.tipo === 'abrir-conversa-nova') await this.abrirConversaNova(efeito.chat, desfazer);
        else this.executar(efeito);
      }
      return OK;
    } catch (e) {
      return erro(mensagemDe(e));
    } finally {
      this.avisar();
    }
  }

  private async abrirConversaNova(id: ChatId, desfazer?: () => Resultado<Efeitos>): Promise<void> {
    try {
      const adaptador = this.adaptadores.get(id);
      if (adaptador === undefined) throw new Error('chat sem adaptador');
      await adaptador.abrirConversaNova();
    } catch (e) {
      const volta = desfazer?.();
      if (volta?.ok) {
        for (const efeito of volta.valor) if (efeito.tipo !== 'abrir-conversa-nova') this.executar(efeito);
      }
      throw new Error(`Não consegui abrir conversa nova em ${this.nome(id)}: ${mensagemDe(e)}`);
    }
  }

  private executar(efeito: EfeitoSemEspera): void {
    switch (efeito.tipo) {
      case 'instruir-mestre':
        this.instruir(efeito.chat);
        return;
      case 'pedir-contexto-de-entrada':
        this.pedirContexto(efeito.de, efeito.para, efeito.quanto);
        return;
      case 'revogar-marcas':
        this.revogar((r) => r.principal === efeito.envolvendo || r.destino === efeito.envolvendo);
        return;
      case 'revogar-marcas-entre':
        this.revogar(
          (r) =>
            (r.principal === efeito.a && r.destino === efeito.b) ||
            (r.principal === efeito.b && r.destino === efeito.a),
        );
        return;
      case 'descartar-envios':
        this.fila.descartarEnvolvendo(efeito.envolvendo);
        return;
      case 'descartar-envios-entre':
        this.fila.descartarEntre(efeito.a, efeito.b);
        return;
      default:
        return efeito satisfies never;
    }
  }

  private instruir(mestre: ChatId): void {
    const codigos = this.estado
      .destinosDeDelegacao(mestre)
      .map((id) => ({ nome: this.nome(id), codigo: this.emitirMarca('pedido', mestre, id) }));
    this.fila.adicionar({
      tipo: 'instrucao',
      destino: mestre,
      origem: null,
      sobre: null,
      texto: textos.instrucao(codigos),
      marca: null,
    });
  }

  private pedirContexto(de: ChatId, para: ChatId, quanto: 'tudo' | 'necessario'): void {
    // A conversa nova foi esperada antes deste efeito; nesse meio-tempo o crachá ou a linha podem ter mudado.
    if (!this.estado.ehMestre(de) || !this.estado.linhaAtiva(de, para)) return;
    const codigoContexto = this.emitirMarca('contexto', de, para);
    const codigoPedido = this.emitirMarca('pedido', de, para);
    this.fila.adicionar({
      tipo: 'pedir-contexto',
      destino: de,
      origem: null,
      sobre: para,
      texto: textos.pedirContexto({ para: this.nome(para), quanto, codigoContexto, codigoPedido }),
      marca: null,
    });
  }

  /** O vigia de cada pedido lê a situação da marca de pronto, então revogar aqui já o cancela. */
  private revogar(alcanca: (r: RegistroDeMarca) => boolean): void {
    for (const registro of this.marcas.values()) {
      if (registro.situacao === 'emitida' && alcanca(registro)) registro.situacao = 'revogada';
    }
  }

  private emitirMarca(tipo: TipoMarca, principal: ChatId, destino: ChatId): string {
    const marca = gerarMarca(new Set([...this.marcas.keys(), ...this.marcasDaV2]), this.sortear);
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
      sobre: null,
      texto: textos.resultado({
        de: this.nome(registro.destino),
        como: fim.como,
        texto: fim.texto === null ? null : removerPronto(fim.texto, codigoPronto),
        codigoNovo,
      }),
      marca: codigoPronto,
    });
    this.avisar();
  }

  /** Anota a decisão do Vitin no registro, com o que o envio era (nunca o texto dele). */
  private anotar(decisao: Decisao, envio: EnvioPendente): DecisaoRegistrada {
    return this.registro.anotar(decisao, this.descrever(envio), this.relogio.agora());
  }

  /** O que o envio é, nas palavras da janela: o tipo e entre quais chats. */
  private descrever(envio: EnvioPendente): string {
    if (ehEnvioDaV2(envio.tipo)) return this.coordenacao.descrever(envio);
    const destino = this.nome(envio.destino);
    const origem = envio.origem === null ? 'a janela' : this.nome(envio.origem);
    const sobre = envio.sobre === null ? null : this.nome(envio.sobre);
    switch (envio.tipo) {
      case 'instrucao':
        return sobre === null ? `instrução pro mestre ${destino}` : `aviso pro mestre ${destino} sobre ${sobre}`;
      case 'pedir-contexto':
        return `pedido de contexto pro mestre ${destino} (${sobre ?? '?'} entrou)`;
      case 'contexto':
        return `contexto de ${origem} pra ${destino}`;
      case 'pedido':
        return `pedido de ${origem} pra ${destino}`;
      case 'resultado':
        return `resposta de ${origem} pra ${destino}`;
      default:
        return envio.tipo satisfies never;
    }
  }

  private chatsDoGrupo(id: ChatId): readonly ChatId[] {
    return this.estado.foto().grupos.find((g) => g.chats.includes(id))?.chats ?? [id];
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
