import type { ChatId, Efeito, FotoDoEstado, Linha, Modo, Resultado } from './tipos';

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
 * - Ligar alguém ao mestre abre conversa nova nesse alguém e pede ao mestre o contexto de entrada.
 * - Ligar dois grupos que têm mestre: fica o mestre do grupo de onde a linha saiu.*
 * - Chat que perde a última linha volta a chat normal e perde o crachá.*
 */
export class Estado {
  private modo: Modo = 'delegar';
  private abertos: ChatId[] = [];
  private readonly linhas = new Map<string, Linha>();
  private readonly mestres = new Set<ChatId>();

  foto(): FotoDoEstado {
    return Object.freeze({
      modo: this.modo,
      chats: Object.freeze([...this.abertos]),
      linhas: Object.freeze([...this.linhas.values()].map((l) => Object.freeze({ ...l }))),
      grupos: Object.freeze(
        this.componentes().map((chats) => Object.freeze({ chats: Object.freeze(chats), mestre: this.mestreEntre(chats) })),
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
    this.abertos = this.abertos.filter((c) => c !== id);
    return ok(estavaLigado ? saiDoCracha(id) : []);
  }

  /** `de` é de onde a linha saiu (o primeiro chat que o Vitin escolheu). */
  ligar(de: ChatId, para: ChatId): Resultado<Efeitos> {
    if (de === para) return erro('Uma linha liga dois chats diferentes.');
    for (const id of [de, para]) if (!this.aberto(id)) return erro(`O chat ${id} está fechado.`);
    if (this.linhas.has(chave(de, para))) return erro(`${de} e ${para} já estão ligados.`);

    const efeitos: Efeito[] = [];
    const mestreDe = this.mestreDoGrupo(de);
    const mestrePara = this.mestreDoGrupo(para);
    if (mestreDe !== null && mestrePara !== null && mestreDe !== mestrePara) {
      // Dois grupos com mestre viram um só: fica o mestre do grupo de onde a linha saiu.
      this.mestres.delete(mestrePara);
      efeitos.push(...saiDoCracha(mestrePara));
    }
    this.linhas.set(chave(de, para), { a: de, b: para, estado: 'ativa' });

    const mestre = this.mestreDoGrupo(de);
    if (mestre === de || mestre === para) {
      const entra = mestre === de ? para : de;
      efeitos.push(
        { tipo: 'abrir-conversa-nova', chat: entra },
        { tipo: 'pedir-contexto-de-entrada', de: mestre, para: entra, quanto: this.modo === 'comparar' ? 'tudo' : 'necessario' },
      );
    }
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

  // ---------- consultas ----------

  aberto(id: ChatId): boolean {
    return this.abertos.includes(id);
  }

  ehMestre(id: ChatId): boolean {
    return this.mestres.has(id);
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

  /** O comparar vai pra quem tem pelo menos uma linha ativa. */
  destinatariosDoComparar(): ChatId[] {
    return this.abertos.filter((id) => this.vizinhosAtivos(id).length > 0);
  }

  // ---------- grupos ----------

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
