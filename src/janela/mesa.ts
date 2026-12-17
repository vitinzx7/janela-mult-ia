// A mesa: cada chat é um quadro solto que o Vitin arrasta, redimensiona e sobrepõe. Sem electron:
// só geometria e ordem de empilhamento, tudo testado. Quem desenha e mexe nas views é o main.ts.
import type { IaId } from '../nucleo/tipos';

/** Um chat na mesa. Pode haver mais de um da mesma IA: claude-1, claude-2... */
export type ChatId = string;

export interface Retangulo {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A moldura de cada chat: barra de título em cima e borda em volta (onde se redimensiona). */
export const ALTURA_TITULO = 30;
export const BORDA = 6;
export const LARGURA_MINIMA = 360;
export const ALTURA_MINIMA = 240;
/** Espaço entre os quadros da primeira arrumação e o passo da cascata dos que vêm depois. */
export const VAO = 12;
export const CASCATA = 32;
/** Largura máxima de um chat novo; o Vitin aumenta se quiser. */
export const LARGURA_PADRAO_MAXIMA = 640;
/** Quanto um chat maximizado precisa ser arrastado pra restaurar (menos que isso é tremida de clique). */
export const ARRASTO_QUE_RESTAURA = 4;

export interface ChatNaMesa {
  readonly id: ChatId;
  readonly ia: IaId;
  readonly numero: number;
  /** O quadro inteiro (moldura + página) como aparece agora, em coordenadas da janela. */
  readonly quadro: Retangulo;
  readonly visivel: boolean;
  /** Ocupa a mesa toda; restaurar volta pro lugar escolhido. */
  readonly maximizado: boolean;
}

/** O que a janela guarda de cada chat pra reabrir igual na próxima vez. */
export interface ChatArrumado {
  readonly ia: IaId;
  readonly numero: number;
  /** O lugar escolhido pelo Vitin (não o encaixado na janela de agora nem o maximizado). */
  readonly quadro: Retangulo;
  readonly visivel: boolean;
  readonly maximizado: boolean;
}

/** Que lados um gesto puxa. Nenhum lado = arrastar o quadro inteiro (pela barra de título). */
export interface Lados {
  readonly cima: boolean;
  readonly baixo: boolean;
  readonly esquerda: boolean;
  readonly direita: boolean;
}

export const MOVER: Lados = { cima: false, baixo: false, esquerda: false, direita: false };

const ehMover = (l: Lados): boolean => !l.cima && !l.baixo && !l.esquerda && !l.direita;

/** Como Math.min(Math.max(v, min), max), mas se o espaço não cabe (max < min) vale o min. */
function limitar(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(v, max));
}

const sobrepoe = (a: Retangulo, b: Retangulo): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Onde a página do site fica dentro do quadro (coordenadas relativas ao quadro). */
export function areaDaPagina(quadro: Retangulo): Retangulo {
  return {
    x: BORDA,
    y: ALTURA_TITULO,
    width: Math.max(0, quadro.width - 2 * BORDA),
    height: Math.max(0, quadro.height - ALTURA_TITULO - BORDA),
  };
}

export class Mesa {
  /** Ordem de empilhamento: o último está na frente. */
  private lista: ChatNaMesa[] = [];
  /** Quadro de cada chat no começo do gesto em andamento: o gesto é medido a partir dele. */
  private readonly gestos = new Map<ChatId, Retangulo>();
  /**
   * Onde o Vitin pôs cada chat. O quadro que aparece é este encaixado na janela de agora: encolher a
   * janela empurra os chats pra dentro, e crescer de novo devolve cada um pro lugar escolhido.
   */
  private readonly escolhidos = new Map<ChatId, Retangulo>();

  constructor(private area: Retangulo) {}

  chats(): readonly ChatNaMesa[] {
    return [...this.lista];
  }

  pegar(id: ChatId): ChatNaMesa | undefined {
    return this.lista.find((c) => c.id === id);
  }

  /** O chat visível mais na frente, ou null. */
  daFrente(): ChatId | null {
    for (let i = this.lista.length - 1; i >= 0; i--) {
      const c = this.lista[i];
      if (c?.visivel) return c.id;
    }
    return null;
  }

  /** Chat novo da IA, com o menor número livre (fechar o claude-1 libera o 1). */
  adicionar(ia: IaId): ChatNaMesa {
    let numero = 1;
    while (this.lista.some((c) => c.ia === ia && c.numero === numero)) numero++;
    const chat: ChatNaMesa = {
      id: `${ia}-${numero}`,
      ia,
      numero,
      quadro: this.lugarNovo(),
      visivel: true,
      maximizado: false,
    };
    this.lista.push(chat);
    this.escolhidos.set(chat.id, chat.quadro);
    return chat;
  }

  /**
   * Reabre um chat como estava na última vez: mesmo número (se estiver livre) e mesmo lugar, encaixado na
   * janela de agora. Número ocupado ou inválido: vale o próximo livre, como no adicionar.
   */
  restaurar(salvo: ChatArrumado): ChatNaMesa {
    let numero = Number.isInteger(salvo.numero) && salvo.numero >= 1 ? salvo.numero : 1;
    while (this.lista.some((c) => c.ia === salvo.ia && c.numero === numero)) numero++;
    const escolhido = this.encaixar(salvo.quadro);
    const chat: ChatNaMesa = {
      id: `${salvo.ia}-${numero}`,
      ia: salvo.ia,
      numero,
      quadro: salvo.maximizado ? this.inteira() : escolhido,
      visivel: salvo.visivel,
      maximizado: salvo.maximizado,
    };
    this.lista.push(chat);
    this.escolhidos.set(chat.id, escolhido);
    return chat;
  }

  /** O que guardar pra reabrir igual: cada chat na ordem de empilhamento (o último na frente). */
  arrumacao(): ChatArrumado[] {
    return this.lista.map((c) => ({
      ia: c.ia,
      numero: c.numero,
      quadro: this.escolhidos.get(c.id) ?? c.quadro,
      visivel: c.visivel,
      maximizado: c.maximizado,
    }));
  }

  /** Maximiza (ocupa a mesa toda) ou restaura (volta pro lugar escolhido). Devolve false se o chat não existe. */
  maximizar(id: ChatId): boolean {
    const chat = this.pegar(id);
    if (chat === undefined) return false;
    const quadro = chat.maximizado ? this.encaixar(this.escolhidos.get(id) ?? chat.quadro) : this.inteira();
    this.trocar(id, (c) => ({ ...c, maximizado: !c.maximizado, quadro }));
    this.trazerPraFrente(id);
    return true;
  }

  remover(id: ChatId): boolean {
    const antes = this.lista.length;
    this.lista = this.lista.filter((c) => c.id !== id);
    this.gestos.delete(id);
    this.escolhidos.delete(id);
    return this.lista.length < antes;
  }

  /** Devolve true se a ordem mudou (quem já estava na frente não muda nada). */
  trazerPraFrente(id: ChatId): boolean {
    const i = this.lista.findIndex((c) => c.id === id);
    if (i < 0 || i === this.lista.length - 1) return false;
    const [chat] = this.lista.splice(i, 1);
    if (chat) this.lista.push(chat);
    return true;
  }

  esconder(id: ChatId): boolean {
    return this.trocar(id, (c) => (c.visivel ? { ...c, visivel: false } : c));
  }

  /** Mostra e traz pra frente. */
  mostrar(id: ChatId): boolean {
    const mudou = this.trocar(id, (c) => (c.visivel ? c : { ...c, visivel: true }));
    return this.trazerPraFrente(id) || mudou;
  }

  comecarGesto(id: ChatId): boolean {
    const chat = this.pegar(id);
    if (chat === undefined) return false;
    this.gestos.set(id, chat.quadro);
    this.trazerPraFrente(id);
    return true;
  }

  /**
   * Aplica o gesto em andamento: dx e dy contam desde o começo do gesto (não desde o último
   * movimento), então o quadro não "escorrega" quando bate na beira da mesa e volta.
   */
  gesto(id: ChatId, lados: Lados, dx: number, dy: number): Retangulo | null {
    const chat = this.pegar(id);
    if (chat?.maximizado && this.gestos.has(id)) {
      // Arrastar um chat maximizado restaura ele, como numa janela do sistema, e o gesto segue do lugar
      // escolhido. Tremida de clique (duplo clique pra restaurar) não conta.
      if (Math.abs(dx) < ARRASTO_QUE_RESTAURA && Math.abs(dy) < ARRASTO_QUE_RESTAURA) return chat.quadro;
      const restaurado = this.encaixar(this.escolhidos.get(id) ?? chat.quadro);
      this.trocar(id, (c) => ({ ...c, maximizado: false, quadro: restaurado }));
      this.gestos.set(id, restaurado);
    }
    const o = this.gestos.get(id);
    if (o === undefined) return null;
    const a = this.area;
    let quadro: Retangulo;
    if (ehMover(lados)) {
      quadro = this.encaixar({ ...o, x: o.x + dx, y: o.y + dy });
    } else {
      let esq = o.x;
      let dir = o.x + o.width;
      let topo = o.y;
      let base = o.y + o.height;
      if (lados.esquerda) esq = limitar(o.x + dx, a.x, dir - LARGURA_MINIMA);
      if (lados.direita) dir = limitar(o.x + o.width + dx, esq + LARGURA_MINIMA, a.x + a.width);
      if (lados.cima) topo = limitar(o.y + dy, a.y, base - ALTURA_MINIMA);
      if (lados.baixo) base = limitar(o.y + o.height + dy, topo + ALTURA_MINIMA, a.y + a.height);
      quadro = { x: esq, y: topo, width: dir - esq, height: base - topo };
    }
    this.trocar(id, (c) => ({ ...c, quadro }));
    this.escolhidos.set(id, quadro);
    return quadro;
  }

  terminarGesto(id: ChatId): void {
    this.gestos.delete(id);
  }

  /** A janela mudou de tamanho: cada chat aparece no lugar escolhido, empurrado pra dentro se não couber. */
  mudarArea(area: Retangulo): void {
    this.area = area;
    this.lista = this.lista.map((c) => ({
      ...c,
      quadro: c.maximizado ? this.inteira() : this.encaixar(this.escolhidos.get(c.id) ?? c.quadro),
    }));
  }

  /** A mesa toda: é o quadro de um chat maximizado. */
  private inteira(): Retangulo {
    return { ...this.area };
  }

  /** Cabe inteiro na mesa: encolhe até o mínimo se precisar e empurra pra dentro. */
  private encaixar(q: Retangulo): Retangulo {
    const a = this.area;
    const width = limitar(q.width, LARGURA_MINIMA, a.width);
    const height = limitar(q.height, ALTURA_MINIMA, a.height);
    return {
      x: limitar(q.x, a.x, a.x + a.width - width),
      y: limitar(q.y, a.y, a.y + a.height - height),
      width,
      height,
    };
  }

  /**
   * Os primeiros chats ficam lado a lado, na altura toda e sem se cobrir (a arrumação de partida).
   * Sem vaga na fileira, o novo nasce menor e desce em diagonal a partir do canto, pulando posição
   * onde já tem um chat: assim nenhum nasce exatamente em cima de outro, escondendo ele.
   */
  private lugarNovo(): Retangulo {
    const a = this.area;
    const width = limitar(Math.floor((a.width - 4 * VAO) / 3), LARGURA_MINIMA, LARGURA_PADRAO_MAXIMA);
    const height = Math.max(ALTURA_MINIMA, a.height - 2 * VAO);
    const visiveis = this.lista.filter((c) => c.visivel).map((c) => c.quadro);
    for (let x = a.x + VAO; x + width <= a.x + a.width; x += width + VAO) {
      const vaga = { x, y: a.y + VAO, width, height };
      if (!visiveis.some((q) => sobrepoe(q, vaga))) return this.encaixar(vaga);
    }
    const alturaExtra = limitar(Math.floor(a.height * 0.6), ALTURA_MINIMA, a.height);
    const passos =
      1 +
      Math.max(
        0,
        Math.min(Math.floor((a.width - width - VAO) / CASCATA), Math.floor((a.height - alturaExtra - VAO) / CASCATA)),
      );
    const ocupado = (x: number, y: number): boolean => this.lista.some((c) => c.quadro.x === x && c.quadro.y === y);
    for (let k = 0; k < passos; k++) {
      const x = a.x + VAO + k * CASCATA;
      const y = a.y + VAO + k * CASCATA;
      if (!ocupado(x, y)) return this.encaixar({ x, y, width, height: alturaExtra });
    }
    // A diagonal inteira está ocupada: sobrepõe no canto; o Vitin arrasta.
    return this.encaixar({ x: a.x + VAO, y: a.y + VAO, width, height: alturaExtra });
  }

  private trocar(id: ChatId, f: (c: ChatNaMesa) => ChatNaMesa): boolean {
    let mudou = false;
    this.lista = this.lista.map((c) => {
      if (c.id !== id) return c;
      const novo = f(c);
      if (novo !== c) mudou = true;
      return novo;
    });
    return mudou;
  }
}
