// Marcas do protocolo do delegar. Todo literal do formato (colchetes, palavras) fica só aqui.
// O texto chega já renderizado pelo chat, então a leitura tolera espaço extra, NBSP, largura zero
// e caixa; o que a IA escreve é dado, não ordem: só vale marca que a janela emitiu.
import { randomInt } from 'node:crypto';

export const ALFABETO_MARCA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TAMANHO_MARCA = 4;

const MAX_TENTATIVAS = 1000;

export function gerarMarca(
  usadas: ReadonlySet<string>,
  sortear: (max: number) => number = (max) => randomInt(max),
): string {
  for (let tentativa = 0; tentativa < MAX_TENTATIVAS; tentativa++) {
    let marca = '';
    for (let i = 0; i < TAMANHO_MARCA; i++) marca += ALFABETO_MARCA[sortear(ALFABETO_MARCA.length)];
    if (!usadas.has(marca)) return marca;
  }
  throw new Error('não consegui gerar uma marca livre');
}

export const aberturaPedido = (m: string): string => `[[PEDIDO ${m}]]`;
export const aberturaContexto = (m: string): string => `[[CONTEXTO ${m}]]`;
export const fechamento = (m: string): string => `[[FIM ${m}]]`;
export const pronto = (m: string): string => `[[PRONTO ${m}]]`;
/** Abre o bloco do boletim da tarefa e do coordenador (v2). Fecha com o mesmo `fechamento`. */
export const aberturaBoletim = (m: string): string => `[[BOLETIM ${m}]]`;
/** Abre o bloco em que o coordenador pede uma tarefa nova (v2). Fecha com o mesmo `fechamento`. */
export const aberturaTarefa = (m: string): string => `[[TAREFA ${m}]]`;

export function normalizar(texto: string): string {
  return texto.replace(/[\u200B\u200C\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ');
}

export interface BlocoAchado {
  readonly marca: string;
  readonly conteudo: string;
}

const MARCA_REGEX = `[${ALFABETO_MARCA}]{${TAMANHO_MARCA}}`;
const FIM_DE_LINHA_PERMITIDO = '[\\s.,;:!?)"\'*_`]*';

interface Ficha {
  readonly abre: boolean;
  readonly marca: string;
  readonly inicio: number;
  readonly fim: number;
}

/** Palavras que abrem um bloco. O delegar, o boletim e a tarefa nunca se enxergam: cada um procura só as dele. */
const ABRE_DELEGAR = 'PEDIDO|CONTEXTO';
const ABRE_BOLETIM = 'BOLETIM';
const ABRE_TAREFA = 'TAREFA';

function fichas(texto: string, marcasValidas: ReadonlySet<string>, abre: string): Ficha[] {
  const re = new RegExp(`\\[\\[\\s*(${abre}|FIM)\\s+(${MARCA_REGEX})\\s*\\]\\]`, 'gi');
  const achadas: Ficha[] = [];
  for (const m of texto.matchAll(re)) {
    const palavra = (m[1] ?? '').toUpperCase();
    const marca = (m[2] ?? '').toUpperCase();
    if (!marcasValidas.has(marca)) continue;
    achadas.push({
      abre: palavra !== 'FIM',
      marca,
      inicio: m.index,
      fim: m.index + m[0].length,
    });
  }
  return achadas;
}

function sozinhaNaLinha(texto: string, f: Ficha): boolean {
  const antes = texto.lastIndexOf('\n', f.inicio - 1) + 1;
  const depoisBruto = texto.indexOf('\n', f.fim);
  const depois = depoisBruto === -1 ? texto.length : depoisBruto;
  return texto.slice(antes, f.inicio).trim() === '' && texto.slice(f.fim, depois).trim() === '';
}

/**
 * Cada abertura casa com o primeiro fechamento seguinte da mesma marca. A IA pode citar as marcas
 * numa frase antes ou depois do bloco de verdade; entre vários candidatos da mesma marca vale o que
 * tem abertura e fechamento sozinhos na linha. Se nenhum ou mais de um tiver, vale o último.
 */
export function acharBlocos(texto: string, marcasValidas: ReadonlySet<string>): BlocoAchado[] {
  return blocos(texto, marcasValidas, ABRE_DELEGAR);
}

/**
 * O bloco do boletim com a marca que a janela emitiu pra este pedido, ou null. Mesmas regras do delegar
 * (citação das marcas numa frase, marca sozinha na linha); bloco de pedido ou contexto não conta.
 */
export function acharBoletim(texto: string, marca: string): string | null {
  return blocos(texto, new Set([marca.toUpperCase()]), ABRE_BOLETIM)[0]?.conteudo ?? null;
}

/**
 * Os blocos de tarefa nova com a marca do coordenador, em ordem: um por tarefa, e pode haver vários na mesma
 * resposta. Aqui a marca vale enquanto ele tiver o crachá, então só conta bloco com as duas marcas sozinhas na
 * linha: uma citação das marcas numa frase nunca vira tarefa.
 */
export function acharTarefas(texto: string, marca: string): string[] {
  const t = normalizar(texto);
  const todas = fichas(t, new Set([marca.toUpperCase()]), ABRE_TAREFA);
  const achados: string[] = [];
  let depoisDe = 0;
  for (const ab of todas) {
    if (!ab.abre || ab.inicio < depoisDe || !sozinhaNaLinha(t, ab)) continue;
    const fe = todas.find((f) => !f.abre && f.inicio >= ab.fim);
    if (!fe || !sozinhaNaLinha(t, fe)) continue;
    // Outra abertura antes do fechamento: este bloco ficou sem fechar (a IA errou a marca e escreveu de novo).
    // Vale só o de dentro; senão o pedido engoliria o bloco quebrado e o texto entre os dois.
    if (todas.some((o) => o.abre && o.inicio >= ab.fim && o.inicio < fe.inicio && sozinhaNaLinha(t, o))) continue;
    const conteudo = t.slice(ab.fim, fe.inicio).trim();
    depoisDe = fe.fim;
    if (conteudo !== '') achados.push(conteudo);
  }
  return achados;
}

function blocos(texto: string, marcasValidas: ReadonlySet<string>, abre: string): BlocoAchado[] {
  const t = normalizar(texto);
  const todas = fichas(t, marcasValidas, abre);
  const porMarca = new Map<string, { ab: Ficha; fe: Ficha; conteudo: string }[]>();
  for (const ab of todas) {
    if (!ab.abre) continue;
    const fe = todas.find((f) => !f.abre && f.marca === ab.marca && f.inicio >= ab.fim);
    if (!fe) continue;
    const conteudo = t.slice(ab.fim, fe.inicio).trim();
    if (conteudo === '') continue;
    const lista = porMarca.get(ab.marca) ?? [];
    lista.push({ ab, fe, conteudo });
    porMarca.set(ab.marca, lista);
  }
  const escolhidos: { posicao: number; bloco: BlocoAchado }[] = [];
  for (const [marca, lista] of porMarca) {
    const limpos = lista.filter((c) => sozinhaNaLinha(t, c.ab) && sozinhaNaLinha(t, c.fe));
    const c = limpos.length === 1 ? limpos[0] : lista[lista.length - 1];
    if (!c) continue;
    escolhidos.push({ posicao: c.ab.inicio, bloco: { marca, conteudo: c.conteudo } });
  }
  return escolhidos.sort((a, b) => a.posicao - b.posicao).map((e) => e.bloco);
}

function regexPronto(marca: string): RegExp | null {
  if (!new RegExp(`^${MARCA_REGEX}$`, 'i').test(marca)) return null;
  return new RegExp(`\\[\\[\\s*PRONTO\\s+${marca}\\s*\\]\\]${FIM_DE_LINHA_PERMITIDO}$`, 'i');
}

function ultimaLinha(texto: string): { inicio: number; linha: string } {
  const t = texto.trimEnd();
  const inicio = t.lastIndexOf('\n') + 1;
  return { inicio, linha: t.slice(inicio) };
}

export function terminouComMarca(resposta: string, marca: string): boolean {
  const re = regexPronto(marca);
  if (!re) return false;
  return re.test(ultimaLinha(normalizar(resposta)).linha);
}

export function removerPronto(resposta: string, marca: string): string {
  const t = normalizar(resposta).trimEnd();
  const re = regexPronto(marca);
  if (!re) return t.trim();
  const { inicio, linha } = ultimaLinha(t);
  const m = re.exec(linha);
  if (!m) return t.trim();
  return (t.slice(0, inicio) + linha.slice(0, m.index)).trim();
}
