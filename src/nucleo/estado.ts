import type { ChatId, Efeito, FotoDoEstado, Linha, Modo, ModoDoGrupo, Resultado } from './tipos';

type Efeitos = readonly Efeito[];

const ok = (efeitos: Efeitos = []): Resultado<Efeitos> => ({ ok: true, valor: efeitos });
const erro = (mensagem: string): Resultado<Efeitos> => ({ ok: false, erro: mensagem });

/** A mesma linha não importa a ordem: claude-1|gemini-1 e gemini-1|claude-1 são uma só. */
const chave = (a: ChatId, b: ChatId): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const saiDoCracha = (id: ChatId): Efeito[] => [
  { tipo: 'revogar-marcas', envolvendo: id },
  { tipo: 'descartar-envios', envolvendo: id },
];

/**
 * Decide e devolve efeitos; não executa nada. Quem executa é o orquestrador.
 *
 * Regras (as marcadas com * foram decididas na construção, não no briefing):
 * - Uma linha liga dois chats; só troca mensagem quem está ligado direto por uma linha ativa.
 * - Grupo = chats ligados entre si, direto ou por outros. Cada grupo trabalha sozinho e tem no
 *   máximo um mestre (o crachá daquele grupo).
 * - O mestre delega só pros vizinhos diretos. Quem está no grupo mas não encosta no mestre fica parado.*
 * - Ligar alguém ao mestre abre conversa nova nesse alguém. O contexto de entrada só vai quando o Vitin
 *   pede ("passar contexto"), não sozinho (pedido dele em 09/11).
 * - Ligar dois grupos que têm mestre: fica o mestre do grupo de onde a linha saiu.*
 * - Chat que perde a última linha volta a chat normal e perde o crachá.*
 * - Cada grupo tem um modo: agente (o de sempre) ou memória única.
 * - Memória única não tem mestre: mudar pra ela tira o crachá do grupo, e ninguém recebe crachá nela.*
 * - Chat sozinho que entra num grupo fica no modo do grupo; dois grupos que se ligam ficam no modo do
 *   grupo de onde a linha saiu.*
 * - O comparar não vai pra quem está em memória única (lá não tem caixa única).*
 */
export class Estado {
  private modo: Modo = 'delegar';
  private abertos: ChatId[] = [];
  private readonly linhas = new Map<string, Linha>();
  private readonly mestres = new Set<ChatId>();
  /** O modo de cada chat; todos os chats de um grupo têm o mesmo. Vale só pra quem tem linha. */
  private readonly modos = new Map<ChatId, ModoDoGrupo>();

  foto(): FotoDoEstado {
    return Object.freeze({
      modo: this.modo,
      chats: Object.freeze([...this.abertos]),
      linhas: Object.freeze([...this.linhas.values()].map((l) => Object.freeze({ ...l }))),
      grupos: Object.freeze(
        this.componentes().map((chats) =>
          Object.freeze({
            chats: Object.freeze(chats),
            mestre: this.mestreEntre(chats),
            modo: this.modoDe(chats[0] ?? ''),
          }),
        ),
      ),
    });
  }

  abrirChat(id: ChatId): Resultado<Efeitos> {
    if (!this.aberto(id)) this.abertos.push(id);
    return ok();
  }

  fecharChat(id: ChatId): Resultado<Efeitos> {
    if (!this.aberto(id)) return ok();
    const estavaLigado = this.linhasDe(id).length > 0 || this.mestres.has(id);
    for (const l of this.linhasDe(id)) this.linhas.delete(chave(l.a, l.b));
    this.mestres.delete(id);
    this.modos.delete(id);
    this.abertos = this.abertos.filter((c) => c !== id);
    return ok(estavaLigado ? saiDoCracha(id) : []);
  }

  /** `de` é de onde a linha saiu (o primeiro chat que o Vitin escolheu). */
  ligar(de: ChatId, para: ChatId): Resultado<Efeitos> {
    if (de === para) return erro('Uma linha liga dois chats diferentes.');
    for (const id of [de, para]) if (!this.aberto(id)) return erro(`O chat ${id} está fechado.`);
    if (this.linhas.has(chave(de, para))) return erro(`${de} e ${para} já estão ligados.`);

    // O modo do grupo que nasce: o de onde a linha saiu; chat sozinho não tem modo e entra no do outro.
    const modo =
      this.linhasDe(de).length > 0 ? this.modoDe(de) : this.linhasDe(para).length > 0 ? this.modoDe(para) : 'agente';
    const efeitos: Efeito[] = [];
    const mestreDe = this.mestreDoGrupo(de);
    const mestrePara = this.mestreDoGrupo(para);
    if (mestreDe !== null && mestrePara !== null && mestreDe !== mestrePara) {
      // Dois grupos com mestre viram um só: fica o mestre do grupo de onde a linha saiu.
      this.mestres.delete(mestrePara);
      efeitos.push(...saiDoCracha(mestrePara));
    }
    this.linhas.set(chave(de, para), { a: de, b: para, estado: 'ativa' });
    for (const c of this.grupoDe(de)) this.modos.set(c, modo);

    if (modo === 'memoria-unica') {
      // Memória única não tem mestre: quem tinha crachá no pedaço que entrou perde. Sem conversa nova nem contexto.
      efeitos.push(...this.tirarCrachaDoGrupo(de));
      return ok(efeitos);
    }

    const mestre = this.mestreDoGrupo(de);
    if (mestre === de || mestre === para)
      efeitos.push({ tipo: 'abrir-conversa-nova', chat: mestre === de ? para : de });
    return ok(efeitos);
  }

  /** A linha continua lá (a conversa também), mas nada passa por ela até retomar. */
  pausarLinha(a: ChatId, b: ChatId): Resultado<Efeitos> {
    const l = this.linhas.get(chave(a, b));
    if (l === undefined) return erro(`${a} e ${b} não estão ligados.`);
    if (l.estado === 'ativa') this.linhas.set(chave(a, b), { ...l, estado: 'pausada' });
    return ok();
  }

  retomarLinha(a: ChatId, b: ChatId): Resultado<Efeitos> {
    const l = this.linhas.get(chave(a, b));
    if (l === undefined) return erro(`${a} e ${b} não estão ligados.`);
    if (l.estado === 'pausada') this.linhas.set(chave(a, b), { ...l, estado: 'ativa' });
    return ok();
  }

  desligar(a: ChatId, b: ChatId): Resultado<Efeitos> {
    if (!this.linhas.delete(chave(a, b))) return ok();
    const efeitos: Efeito[] = [
      { tipo: 'revogar-marcas-entre', a, b },
      { tipo: 'descartar-envios-entre', a, b },
    ];
    // Sem linha nenhuma, o chat volta a ser chat normal: um mestre sozinho não manda em ninguém.
    for (const id of [a, b]) {
      if (this.mestres.has(id) && this.linhasDe(id).length === 0) {
        this.mestres.delete(id);
        efeitos.push(...saiDoCracha(id));
      }
    }
    return ok(efeitos);
  }

  /** O crachá do grupo do chat vai pra ele; quem tinha o crachá desse grupo perde. */
  passarCracha(id: ChatId): Resultado<Efeitos> {
    if (!this.aberto(id)) return erro(`O chat ${id} está fechado.`);
    if (this.linhasDe(id).length === 0) {
      return erro(`Só quem está ligado a alguém pode ser mestre; ${id} não tem linha.`);
    }
    if (this.modoDe(id) === 'memoria-unica') {
      return erro('No modo memória única o grupo não tem mestre; volte o grupo pro modo agente pra dar o crachá.');
    }
    const antigo = this.mestreDoGrupo(id);
    if (antigo === id) return ok();
    const efeitos: Efeito[] = [];
    if (antigo !== null) {
      this.mestres.delete(antigo);
      efeitos.push(...saiDoCracha(antigo));
    }
    this.mestres.add(id);
    efeitos.push({ tipo: 'instruir-mestre', chat: id });
    return ok(efeitos);
  }

  mudarModo(modo: Modo): Resultado<Efeitos> {
    this.modo = modo;
    return ok();
  }

  /**
   * "Passar contexto" (modo agente): o mestre do grupo escreve pra esse chat o contexto de entrada. Só vale
   * pra quem está ligado direto ao mestre por uma linha ativa.
   */
  passarContexto(id: ChatId): Resultado<Efeitos> {
    if (!this.aberto(id)) return erro(`O chat ${id} está fechado.`);
    const mestre = this.mestreDoGrupo(id);
    if (this.modoDe(id) !== 'agente' || mestre === null)
      return erro('Passar contexto é do modo agente, num grupo com mestre (★).');
    if (mestre === id) return erro('O mestre não passa contexto pra ele mesmo; escolha um chat ligado a ele.');
    if (!this.linhaAtiva(mestre, id)) return erro('Esse chat não está ligado direto ao mestre por uma linha ativa.');
    return ok([
      {
        tipo: 'pedir-contexto-de-entrada',
        de: mestre,
        para: id,
        quanto: this.modo === 'comparar' ? 'tudo' : 'necessario',
      },
    ]);
  }

  /** Dá pra passar contexto pra esse chat agora (o botão aparece só quando dá). */
  podePassarContexto(id: ChatId): boolean {
    return this.passarContexto(id).ok;
  }

  /** Muda o modo do grupo inteiro do chat. Ir pra memória única tira o crachá de quem tinha. */
  mudarModoDoGrupo(id: ChatId, modo: ModoDoGrupo): Resultado<Efeitos> {
    if (!this.aberto(id)) return erro(`O chat ${id} está fechado.`);
    if (this.linhasDe(id).length === 0) return erro(`Modo é de grupo, e ${id} não está ligado a ninguém.`);
    if (this.modoDe(id) === modo) return ok();
    for (const c of this.grupoDe(id)) this.modos.set(c, modo);
    return ok(modo === 'memoria-unica' ? this.tirarCrachaDoGrupo(id) : []);
  }

  // ---------- consultas ----------

  aberto(id: ChatId): boolean {
    return this.abertos.includes(id);
  }

  ehMestre(id: ChatId): boolean {
    return this.mestres.has(id);
  }

  /** O modo do grupo do chat (chat sem linha conta como agente, o padrão). */
  modoDe(id: ChatId): ModoDoGrupo {
    return this.linhasDe(id).length > 0 ? (this.modos.get(id) ?? 'agente') : 'agente';
  }

  emMemoriaUnica(id: ChatId): boolean {
    return this.modoDe(id) === 'memoria-unica';
  }

  /** Os chats que estão em grupo de memória única, na ordem em que abriram. */
  chatsEmMemoriaUnica(): ChatId[] {
    return this.abertos.filter((id) => this.emMemoriaUnica(id));
  }

  /**
   * Quem o chat alcança por linhas ativas, direto ou por outros (ele não entra). É de quem a memória única
   * passa pra ele: pausar a linha para de repassar.
   */
  alcancaveisPorLinhaAtiva(id: ChatId): ChatId[] {
    const visto = new Set<ChatId>([id]);
    const fila = [id];
    for (let atual = fila.shift(); atual !== undefined; atual = fila.shift()) {
      for (const outro of this.vizinhosAtivos(atual)) {
        if (!visto.has(outro)) {
          visto.add(outro);
          fila.push(outro);
        }
      }
    }
    return this.abertos.filter((c) => c !== id && visto.has(c));
  }

  /** Os mestres de todos os grupos, na ordem em que os chats abriram. */
  todosOsMestres(): ChatId[] {
    return this.abertos.filter((id) => this.mestres.has(id));
  }

  mestreDoGrupo(id: ChatId): ChatId | null {
    return this.mestreEntre(this.grupoDe(id));
  }

  linhaAtiva(a: ChatId, b: ChatId): boolean {
    return this.linhas.get(chave(a, b))?.estado === 'ativa';
  }

  /** Quem está ligado direto ao chat por uma linha ativa, na ordem em que os chats abriram. */
  vizinhosAtivos(id: ChatId): ChatId[] {
    return this.abertos.filter((outro) => outro !== id && this.linhaAtiva(id, outro));
  }

  /** Pra quem o mestre pode pedir: os vizinhos diretos por linha ativa. Quem não é mestre não pede. */
  destinosDeDelegacao(mestre: ChatId): ChatId[] {
    return this.mestres.has(mestre) ? this.vizinhosAtivos(mestre) : [];
  }

  /** O comparar vai pra quem tem pelo menos uma linha ativa, fora quem está em memória única. */
  destinatariosDoComparar(): ChatId[] {
    return this.abertos.filter((id) => this.vizinhosAtivos(id).length > 0 && !this.emMemoriaUnica(id));
  }

  // ---------- grupos ----------

  /** Tira o crachá de quem tinha no grupo do chat; devolve os efeitos de quem perdeu. */
  private tirarCrachaDoGrupo(id: ChatId): Efeito[] {
    const efeitos: Efeito[] = [];
    for (const c of this.grupoDe(id)) {
      if (this.mestres.delete(c)) efeitos.push(...saiDoCracha(c));
    }
    return efeitos;
  }

  private linhasDe(id: ChatId): Linha[] {
    return [...this.linhas.values()].filter((l) => l.a === id || l.b === id);
  }

  /** O chat e todos os ligados a ele, direto ou por outros (linha pausada também liga). */
  private grupoDe(id: ChatId): ChatId[] {
    const visto = new Set<ChatId>([id]);
    const fila = [id];
    for (let atual = fila.shift(); atual !== undefined; atual = fila.shift()) {
      for (const l of this.linhasDe(atual)) {
        const outro = l.a === atual ? l.b : l.a;
        if (!visto.has(outro)) {
          visto.add(outro);
          fila.push(outro);
        }
      }
    }
    return this.abertos.filter((c) => visto.has(c));
  }

  /** Os grupos de verdade (com pelo menos uma linha), na ordem em que os chats abriram. */
  private componentes(): ChatId[][] {
    const vistos = new Set<ChatId>();
    const grupos: ChatId[][] = [];
    for (const id of this.abertos) {
      if (vistos.has(id) || this.linhasDe(id).length === 0) continue;
      const g = this.grupoDe(id);
      for (const c of g) vistos.add(c);
      grupos.push(g);
    }
    return grupos;
  }

  private mestreEntre(chats: readonly ChatId[]): ChatId | null {
    return chats.find((c) => this.mestres.has(c)) ?? null;
  }
}
