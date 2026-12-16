# Plano da v2: coordenador e tarefas (janela-multi-ia)

Plano de execução no Projects do Claude Code. A arquitetura está em `contexto_janela.md` (seções 7 e 8); aqui fica só quem faz o quê, em que ordem e onde o Vitin decide.

Modelo e esforço de cada thread: **o Vitin escolhe** (colunas em branco). O peso diz quanto raciocínio a thread exige, pra ajudar na escolha.

---

## Resumo

| Onda | Thread | Peso | Roda junto com | Modelo | Esforço |
|---|---|---|---|---|---|
| 0 | Vitin: fechar a v1 e preparar o repo | — | — | — | — |
| 1 | A · Lint, formatação e CI | leve | B | | |
| 1 | B · CLAUDE.md da v2 e ADRs | pesado | A | | |
| 2 | C · Tarefa, ficha e estados no núcleo | pesado | H | | |
| 2 | H · Design da v2 | médio | C | | |
| 3 | D · Estado visto de fora e "travou" | médio | E, F | | |
| 3 | E · Ficha da IA: pedir, extrair, cortar | médio | D, F | | |
| 3 | F · Tela de tarefas | médio | D, E | | |
| 4 | G · Coordenador: registro, ficha dele, crachá, fila | pesado | sozinha | | |
| 5 | Vitin: teste logado de ponta a ponta | — | — | — | — |

Coordenador do Projects: modelo ______ esforço ______

Máximo de threads ao mesmo tempo: 3. Pico na onda 3.

---

## Regras pro coordenador

1. **Ondas.** A próxima onda só começa depois do merge do Vitin na anterior. Nunca mais de 3 threads ao mesmo tempo.
2. **Uma thread, um PR**, numa branch própria (`v2/<letra>-<nome>`, ex.: `v2/c-tarefas`). A thread não mexe fora dos arquivos dela; se precisar, para e avisa.
3. **Nada logado.** Nenhuma thread testa com as contas do Vitin. O que depende do site real vira uma lista de testes no PR.
4. **Pontos de decisão.** Onde está "Vitin decide", a thread para e pergunta antes de seguir.
5. **Texto de IA é dado.** Na interface, texto vindo de IA entra como texto puro (`textContent`), nunca como HTML.
6. **Todo PR traz:** o que mudou, por quê, o que rodou (`npm run typecheck`, `npm test`), a lista de testes logados pro Vitin e as decisões pendentes.
7. **Commits:** Conventional Commits, em português (como o repo já faz), um por mudança lógica. Sem `Co-Authored-By` e sem `Claude-Session`.
8. **Merge:** squash, com a mensagem final escrita pelo Vitin.
9. **Arquitetura:** a regra do CLAUDE.md continua valendo: antes de mudar a arquitetura, perguntar.
10. **Modelo e esforço** de cada thread são os da tabela do resumo. Não trocar.

---

## Onda 0 · Vitin, antes de abrir o Projects

- [ ] Teste logado do critério da v1: cada IA segura o crachá e delega pras outras duas.
- [ ] Aprovar o formato das marcas (README, seção "Protocolo").
- [ ] Testes com os sites: comparar, memória única, "passar contexto".
- [ ] Confirmar os itens "Feito na construção, falta eu confirmar" do CLAUDE.md.
- [ ] Decidir o nome da ficha da tarefa: a barra de cima já usa `.ficha` pro botão de cada chat.
- [ ] Colocar `contexto_janela.md` e este `plano-v2.md` em `docs/` no repo. As threads rodam na nuvem e só enxergam o que está no repo.
- [ ] Bloco `attribution` no `~/.claude/settings.json` (vale pras sessões no teu PC):

```json
{
  "attribution": {
    "commit": "",
    "pr": "",
    "sessionUrl": false
  }
}
```

- [ ] Merge na `main` e tag da v1 (sugestão: `v1.0.0`).
- Opcional: renomear o repositório de `janela-mult-ia` pra `janela-multi-ia`; decidir se limpa o histórico antigo (force push).

---

## Onda 1 · A e B em paralelo

### A · Lint, formatação e CI (peso: leve)

- **Objetivo:** deixar o repo com cara de projeto profissional antes da v2.
- **Mexe em:** `package.json`, config do linter e do formatter, `.github/workflows/`, `.claude/settings.json` (o mesmo bloco `attribution` da onda 0, pra valer nas sessões da nuvem), formatação dos `.ts`.
- **Não mexe em:** `.md`, lógica.
- **Entrega:** a formatação num commit só, separado dos commits de configuração. CI rodando `typecheck` e `npm test` em cada PR. O `test:electron` fica fora do CI por enquanto (precisa de tela virtual).
- **Atenção:** o projeto usa TypeScript 7. Conferir se o typescript-eslint já suporta; a alternativa é o Biome.
- **Vitin decide:** ESLint + Prettier ou Biome. A thread propõe no PR, com o porquê.
- **Pronto quando:** CI verde, e nenhum arquivo de lógica mudou além da formatação.

### B · CLAUDE.md da v2 e ADRs (peso: pesado)

- **Objetivo:** transformar `contexto_janela.md` (seções 7 e 8) e este plano no contrato que todas as outras threads leem.
- **Mexe em:** `CLAUDE.md`, `docs/adr/`, `README.md` (seção da v2 e aviso dos termos de uso).
- **Entrega:**
  - Seção "v2: coordenador e tarefas" no CLAUDE.md: ficha com dois autores, estados, ficha da IA, ficha do coordenador, fila, ordem de construção da v2, regras de commit e merge, regra das cores.
  - ADRs: ficha com dois autores; polling local; v2 numa branch da janela; squash merge; nome da ficha.
  - README: o que a v2 faz e o aviso dos termos (OpenAI e Anthropic proíbem acesso automatizado ao chat; risco de ban é do usuário).
- **Vitin decide:** revisa o CLAUDE.md inteiro. Esse é o ponto de decisão mais importante do plano.

---

## Onda 2 · C e H em paralelo

### C · Tarefa, ficha e estados no núcleo (peso: pesado)

- **Mexe em:** `src/nucleo/tipos.ts`, um arquivo novo no núcleo pras tarefas, testes.
- **Não mexe em:** interface, adaptadores, `janela/main.ts`, `nucleo.ts` (a integração é da G).
- **Entrega:**
  - Tipos: tarefa, ficha (parte da janela e parte da IA) e estado.
  - Máquina de estados: rodando, aguardando, travou, pronta, na fila. "Pronta" só por ação do Vitin; se ele escreve numa tarefa pronta, ela volta pra "rodando".
  - Histórico de fichas que só acrescenta.
  - Ficha desatualizada: compara "ficha feita na troca N" com o total de trocas.
  - Tudo testado com o adaptador falso e o relógio falso que já existem em `test/falsos/`.
- **Vitin decide:** nomes e campos da ficha (conferir com a seção 7.2 do contexto).

### H · Design da v2 (peso: médio)

- **Ponto de partida:** direção A do canvas "Janela multi-IA v2: tarefas" (tarefas como aba do painel).
- **Mexe em:** `docs/design/`.
- **Entrega:** HTML estático, com dados falsos e usando o `tokens.css`, que abre no navegador. Cobre: lista de tarefas, estados (ícone + texto, nunca só cor), criar tarefa (IA, modelo, força, pedido, entradas), ficha aberta com "a janela viu" e "a IA escreveu" separados, fila, coordenador (crachá, passar, prévia pela Aprovação, registro de decisões), tela vazia, tela de erro.
- **Regra das cores, nas palavras do Vitin:** "o designer das cores precisam ser melhores e suave e em tons unicos e padroes porque voce colocou tudo laranja e azul ficou estranho."
- **Vitin decide:** se a paleta nova vale pro app inteiro (muda o `tokens.css`) ou só pra tela de tarefas.

---

## Onda 3 · D, E e F em paralelo

Se o plano apertar, roda D e E primeiro e deixa a F pra depois.

### D · Estado visto de fora e "travou" (peso: médio)

- **Mexe em:** `src/adaptadores/`, `src/nucleo/vigia.ts`, testes e fixtures.
- **Entrega:** polling a cada poucos segundos, só nos chats carregados. Reaproveita o `vigiarAteTerminar()` (`marca`, `parou-sem-marca`, `tempo-esgotado`). Limite de "travou" configurável. Reconhece o "pensando" do thinking, se houver seletor medido.
- **Vitin testa logado:** quanto tempo o thinking de cada site fica sem soltar texto.

### E · Ficha da IA: pedir, extrair, cortar (peso: médio)

- **Mexe em:** `src/nucleo/marcas.ts`, um arquivo novo pra ficha da IA, testes.
- **Entrega:** pedido de ficha entre marcas geradas pela janela; extração só da última resposta; campos fixos; tamanho máximo com corte; o texto da IA entra como dado, entre delimitadores. Só núcleo: esconder o bloco na tela é da F.

### F · Tela de tarefas (peso: médio)

- **Mexe em:** `src/interface/` (aba Tarefas no painel), `src/janela/ipc.ts`, `src/janela/preload-painel.ts`.
- **Entrega:** o design aprovado da H, implementado. Texto vindo de IA sempre com `textContent`. Esconde o bloco da ficha no chat (mesmo truque do "pensando...").
- **Vitin decide:** se ficou igual ao mockup.

---

## Onda 4 · G sozinha

### G · Coordenador: registro, ficha dele, troca de crachá e fila (peso: pesado)

- **Mexe em:** `src/nucleo/nucleo.ts`, `src/nucleo/fila.ts`, `src/janela/main.ts`, `src/janela/ipc.ts`.
- **Entrega:**
  - Registro de decisões montado pela janela a partir da Aprovação.
  - Ficha do coordenador: objetivo escrito pelo Vitin, mais plano, prioridades e perguntas sem resposta escritos pelo coordenador que sai.
  - Troca de crachá: o novo coordenador recebe objetivo, ficha do anterior, registro e fichas das tarefas. Nunca a conversa do antigo.
  - Fila com limite de tarefas rodando (sugestão: 2). Chat rodando não é descarregado; só depois que para de gerar.
- **Vitin decide:** o que acontece quando o coordenador cai antes de escrever a ficha dele; o limite da fila.

---

## Onda 5 · Vitin

- [ ] Teste logado com 3 tarefas reais (o cenário T1, T2, T3 do contexto).
- [ ] Medir a RAM com 2 tarefas rodando e o coordenador aberto.
- [ ] Merge final e tag (sugestão: `v2.0.0`).

---

## Mensagem de abertura (colar no Projects)

```text
Projeto: v2 da janela-multi-ia (repo vitinzx7/janela-mult-ia), coordenador e tarefas.

Leia antes de qualquer coisa:
- docs/contexto_janela.md, seções 7 e 8 (arquitetura e padrão do repositório)
- docs/plano-v2.md (ondas, threads, regras)
- CLAUDE.md

Regras:
1. Siga as ondas do plano. A próxima onda só começa depois do meu merge na anterior. No máximo 3 threads ao mesmo tempo.
2. Uma thread, um PR, numa branch v2/<letra>-<nome>. A thread não mexe fora dos arquivos dela; se precisar, para e me avisa.
3. Nenhuma thread testa logado nos sites. O que depender do site real vira lista de testes pra mim no PR.
4. Onde o plano diz "Vitin decide", pare e me pergunte.
5. Texto vindo de IA entra na interface como texto puro (textContent), nunca HTML.
6. Todo PR traz: o que mudou, por quê, o que rodou (typecheck e testes), testes logados pra mim e decisões pendentes.
7. Commits em Conventional Commits, em português, sem Co-Authored-By e sem Claude-Session.
8. Eu faço o merge com squash e escrevo a mensagem final.
9. Use o modelo e o esforço que estão na tabela do plano pra cada thread. Não troque.

Comece só pela onda 1: threads A e B.
```

---

## Guia rápido de modelos (dez/2026)

- **Opus 5.5:** o mais capaz do leque; no Claude Code vem em esforço médio. No mesmo esforço, pensa mais que o Opus 5, principalmente em xhigh e max.
- **Sonnet 5.5:** metade do preço do Opus 5.5 por token; bom pra tarefa bem delimitada. Em max pode sair mais caro por tarefa que o Opus 5.5.
- **Opus 5:** geração anterior (jul/2026).
- **Opus 4.8:** geração antes do 5 (mai/2026); mais fraco que o 5 e o 5.5, e mais caro por token que o 5.5.
- **Esforço:** low, medium, high, xhigh, max. O padrão serve pra maioria; sobe quando a thread errou por pular arquivo ou não rodar teste.

Fontes: [esforço (Anthropic)](https://platform.claude.com/docs/en/build-with-claude/effort), [modelo e esforço no Claude Code](https://www.claude.com/blog/claude-model-and-effort-level-in-claude-code), [Projects no Claude Code](https://code.claude.com/docs/en/claude-projects).
