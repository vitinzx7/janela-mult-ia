// Interface da própria janela (barra de cima e semáforo). Roda no navegador: sem import/export.
// Os tipos abaixo espelham src/janela/ipc.ts (a interface não pode importar: é script de navegador).

interface LuzUi { cor: 'verde' | 'vermelha' | 'cinza'; faltando: string[] }
interface PassoUi { passo: string; ok: boolean; detalhe: string }
interface PainelUi { ia: string; nome: string; aberto: boolean; visivel: boolean; luz: LuzUi; teste: PassoUi[] }
interface EstadoUi { paineis: PainelUi[]; testando: boolean }

interface ApiDaJanela {
  pedirEstado(): Promise<EstadoUi>;
  comando(c: { tipo: string; ia?: string }): Promise<boolean>;
  aoMudar(cb: (e: EstadoUi) => void): void;
}
// Exposta pelo preload via contextBridge.
const api = (window as unknown as { janela: ApiDaJanela }).janela;

function elemento<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  texto = '',
  classe = '',
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  // Sempre textContent: nada que vem do estado vira HTML.
  el.textContent = texto;
  if (classe) el.className = classe;
  return el;
}

function botao(texto: string, aoClicar: () => void, desligado = false): HTMLButtonElement {
  const b = elemento('button', texto);
  b.type = 'button';
  b.disabled = desligado;
  b.addEventListener('click', aoClicar);
  return b;
}

function desenhar(estado: EstadoUi): void {
  const linha = document.getElementById('linha-paineis');
  const botaoTestar = document.getElementById('testar') as HTMLButtonElement | null;
  const resumo = document.getElementById('resumo-teste');
  if (!linha || !botaoTestar || !resumo) return;

  linha.replaceChildren(
    ...estado.paineis.map((p) => {
      const caixa = elemento('div', '', 'painel');
      const luz = elemento('span', '', `luz ${p.luz.cor}`);
      luz.title = p.luz.cor === 'vermelha' ? `Falta: ${p.luz.faltando.join(', ')}` : p.luz.cor;
      caixa.append(luz, elemento('strong', p.nome));
      if (p.luz.cor === 'vermelha') caixa.append(elemento('span', p.luz.faltando.join(', '), 'falta'));
      caixa.append(
        botao(p.visivel ? 'Esconder' : 'Mostrar', () => void api.comando({ tipo: 'alternar-visivel', ia: p.ia }), !p.aberto),
        botao(p.aberto ? 'Fechar' : 'Reabrir', () => void api.comando({ tipo: 'alternar-aberto', ia: p.ia })),
      );
      return caixa;
    }),
  );

  botaoTestar.disabled = estado.testando;
  resumo.replaceChildren(
    ...estado.paineis
      .filter((p) => p.teste.length > 0)
      .map((p) => {
        const ultimo = p.teste[p.teste.length - 1];
        const ok = ultimo !== undefined && ultimo.ok;
        const span = elemento('span', `${p.nome}: ${p.teste.map((t) => `${t.passo} ${t.ok ? 'ok' : 'FALHOU'}`).join(' > ')}${ok ? '' : ` (${ultimo?.detalhe ?? ''})`}  `, ok ? 'passo-ok' : 'passo-falhou');
        span.title = p.teste.map((t) => `${t.passo}: ${t.detalhe}`).join('\n');
        return span;
      }),
  );
}

document.getElementById('testar')?.addEventListener('click', () => {
  void api.comando({ tipo: 'testar-adaptadores' });
});
api.aoMudar(desenhar);
void api.pedirEstado().then(desenhar);
