import {
  IAS,
  type Efeito,
  type EstadoPainel,
  type FotoDoEstado,
  type IaId,
  type Modo,
  type Resultado,
} from './tipos';

type Efeitos = readonly Efeito[];

const ok = (efeitos: Efeitos = []): Resultado<Efeitos> => ({ ok: true, valor: efeitos });
const erro = (mensagem: string): Resultado<Efeitos> => ({ ok: false, erro: mensagem });

const descartarERevogar = (ia: IaId): Efeito[] => [
  { tipo: 'descartar-envios', envolvendo: ia },
  { tipo: 'revogar-marcas', envolvendo: ia },
];

/** Decide e devolve efeitos; não executa nada. Quem executa é o orquestrador. */
export class Estado {
  private modo: Modo = 'delegar';
  private cracha: IaId | null = null;
  private paineis: Record<IaId, EstadoPainel> = {
    claude: { aberto: false, plug: 'desplugado' },
    chatgpt: { aberto: false, plug: 'desplugado' },
    gemini: { aberto: false, plug: 'desplugado' },
  };

  foto(): FotoDoEstado {
    const paineis = {} as Record<IaId, EstadoPainel>;
    for (const ia of IAS) paineis[ia] = Object.freeze({ ...this.paineis[ia] });
    return Object.freeze({
      modo: this.modo,
      cracha: this.cracha,
      paineis: Object.freeze(paineis),
    });
  }

  abrirPainel(ia: IaId): Resultado<Efeitos> {
    this.paineis[ia] = { ...this.paineis[ia], aberto: true };
    return ok();
  }

  fecharPainel(ia: IaId): Resultado<Efeitos> {
    const estavaAtivo = this.paineis[ia].plug !== 'desplugado';
    const tinhaCracha = this.cracha === ia;
    this.paineis[ia] = { aberto: false, plug: 'desplugado' };
    if (tinhaCracha) this.cracha = null;
    return ok(estavaAtivo || tinhaCracha ? descartarERevogar(ia) : []);
  }

  plugar(ia: IaId): Resultado<Efeitos> {
    const painel = this.paineis[ia];
    if (!painel.aberto) return erro(`O painel de ${ia} está fechado; abra antes de plugar.`);
    if (painel.plug === 'plugado') return ok();
    this.paineis[ia] = { ...painel, plug: 'plugado' };
    if (painel.plug === 'pausado') return ok();

    const efeitos: Efeito[] = [{ tipo: 'abrir-conversa-nova', ia }];
    const de = this.cracha;
    if (de !== null && de !== ia && this.paineis[de].plug === 'plugado') {
      efeitos.push({
        tipo: 'pedir-contexto-de-entrada',
        de,
        para: ia,
        quanto: this.modo === 'comparar' ? 'tudo' : 'necessario',
      });
    }
    return ok(efeitos);
  }

  pausar(ia: IaId): Resultado<Efeitos> {
    const painel = this.paineis[ia];
    if (painel.plug === 'pausado') return ok();
    if (painel.plug === 'desplugado') return erro(`${ia} não está plugado; não há o que pausar.`);
    this.paineis[ia] = { ...painel, plug: 'pausado' };
    return ok();
  }

  desconectar(ia: IaId): Resultado<Efeitos> {
    const painel = this.paineis[ia];
    if (painel.plug === 'desplugado') return ok();
    this.paineis[ia] = { ...painel, plug: 'desplugado' };
    if (this.cracha === ia) this.cracha = null;
    return ok(descartarERevogar(ia));
  }

  passarCracha(ia: IaId): Resultado<Efeitos> {
    if (this.paineis[ia].plug !== 'plugado') {
      return erro(`Só quem está plugado pode ficar com o crachá; ${ia} não está.`);
    }
    const antiga = this.cracha;
    if (antiga === ia) return ok();
    this.cracha = ia;
    const efeitos: Efeito[] = [];
    if (antiga !== null) {
      efeitos.push(
        { tipo: 'revogar-marcas', envolvendo: antiga },
        { tipo: 'descartar-envios', envolvendo: antiga },
      );
    }
    efeitos.push({ tipo: 'instruir-principal', ia });
    return ok(efeitos);
  }

  mudarModo(modo: Modo): Resultado<Efeitos> {
    this.modo = modo;
    return ok();
  }

  destinosDeDelegacao(): IaId[] {
    if (this.cracha === null) return [];
    return this.destinatariosDoComparar().filter((ia) => ia !== this.cracha);
  }

  destinatariosDoComparar(): IaId[] {
    return IAS.filter((ia) => this.podeRepassar(ia));
  }

  podeRepassar(ia: IaId): boolean {
    const painel = this.paineis[ia];
    return painel.aberto && painel.plug === 'plugado';
  }
}
