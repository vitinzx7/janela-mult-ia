# Janela Multi-IA

App pessoal em Electron + TypeScript que junta os chats web do Claude, do ChatGPT e do Gemini numa
janela só, cada um com o login do dono e sem API. O briefing completo (decisões, arquitetura,
protocolo e segurança) está em [CLAUDE.md](CLAUDE.md).

## Onde está

| Etapa | O que é | Onde | Estado |
|---|---|---|---|
| 1 | Spike descartável: 3 painéis, login, escrever/enviar, medir RAM | branch `spike/paineis`, tag `v0.1.0-spike` | feito e testado logado |
| 2 | Núcleo com adaptadores falsos e testes | `main`, tag `v0.2.0` | feito |
| 3 | Adaptadores reais e semáforo | `main` (`npm start`) | seletores refeitos pelo raio-x de 09/11; falta o teste logado confirmar |
| 4 | Plug, crachá e aprovação na interface | — | |
| 5 | Delegar de ponta a ponta | — | |
| 6 | Comparar | — | |

O spike fica fora da `main` de propósito: é pra aprender (o login funciona? quanto pesa?) e depois
jogar fora.

### O que o spike mostrou (2026-11-08)

- Login nas 3 dentro do Electron, inclusive com Google, sem mexer no user agent.
- A janela escreve e envia nas 3: foco na caixa por seletor (num mundo isolado) e
  `webContents.insertText()` + Enter. As 3 responderam ao texto de teste.
- RAM com as 3 logadas: ~1,35 GB somando o RSS dos processos (cada painel 270 a 330 MB). Fechar
  um painel libera o processo dele.
- Sandbox do sistema ativo em todo processo de página (`Seccomp: 2` em `/proc/<pid>/status`).
- O ChatGPT deu uma vez a página de erro 500 da Cloudflare ("Cloudflare: Error", host
  funcionando); sumiu sem mudar nada no app. Deslogado, o fluxo de login respondeu 200 em
  todos os passos.
- O Gemini contacta google-analytics, googletagmanager e doubleclick; o Claude carrega hCaptcha.
  É rastreamento dos próprios sites; bloquear ou não fica pra decidir.

## Rodar

```bash
npm install            # instala as dependências fixadas no package-lock.json
npx install-electron   # o Electron 45 baixa o próprio executável só quando pedido
npm test               # compila (tsc) e roda os testes (node:test)
```

O spike, logado nas contas:

```bash
git switch spike/paineis
npm run spike          # compila e abre a janela com os 3 painéis
git switch main        # volta pro núcleo
```

## Etapa 3: a janela de verdade

`npm start` compila e abre a janela (dados em `~/.config/janela-multi-ia`, separado do spike). Na barra
de cima, uma bolinha por IA: verde (o adaptador acha o que precisa), vermelha (com o que falta, ex.:
`caixa`, `login`) e cinza (fechado ou carregando). O botão "Testar adaptadores" roda as 6 operações em
cada painel e gasta 1 mensagem por IA.

- `src/adaptadores/seletores.ts`: todos os seletores dos 3 sites, cada um com a origem anotada. Caixa,
  parar e resposta vieram do raio-x de 09/11 (página real, logado). A resposta é lida em dois níveis:
  a última mensagem da IA e, dentro dela, só os blocos de texto.
- `src/janela/`: processo principal, segurança dos painéis e da barra, semáforo, teste dos adaptadores.
- `npm run test:electron`: roda as 6 operações no Chromium de verdade contra páginas falsas locais
  (sem rede).
- Conhecido: deslogado, o ChatGPT mostra uma caixa diferente e o semáforo diz `caixa` em vez de `login`.

### Teste logado (2026-11-08)

O que o "Testar adaptadores" mostrou, logado nas 3:

- Claude: passou, mas a leitura veio com texto a mais. Começa com "Claude respondeu: OK" e segue com
  linhas como "Investigando". Parece rótulo de acessibilidade e resumo do raciocínio; falta confirmar.
- ChatGPT: escreveu e enviou, mas a espera esgotou os 120 s sem ler um "OK".
- Gemini: passou.
- O seletor de parar não foi provado em nenhuma: com resposta curta, o teste passa mesmo se o
  "gerando" nunca acender.

Pra consertar medindo em vez de chutar, o teste agora registra a estrutura da página enquanto roda:

- `TESTE <ia> viu +N ms: ...`: uma linha cada vez que muda o gerando, o tipo da resposta lida (nenhuma,
  sem OK, com OK, erro) ou os botões perto da caixa. É aí que o botão de parar aparece.
- `RAIO-X <ia> {...}`: no fim, quantos elementos cada seletor acha, o esboço da última resposta e onde
  o "OK" aparece na página (a cadeia de pais, de dentro pra fora).
- Do texto da página só sai o rótulo dos botões perto da caixa, curto e nunca com @. Título de conversa,
  id de mensagem e texto de resposta não saem (`test/scripts.test.ts` e `npm run test:electron` conferem).

Pra rodar: `npm start 2>&1 | tee .smoke/app.log`, esperar as 3 bolinhas verdes, clicar em "Testar
adaptadores" e esperar o resumo das 3 na barra (até uns 3 min se uma falhar). O teste vai uma IA por vez
(o foco e o teclado são do painel testado), então uma que falha segura as seguintes até o tempo esgotar.

### O que o raio-x mediu (2026-11-09)

- Claude: o parar é `button[data-testid="chat-input-stop"]`; nenhum candidato antigo batia, então o
  "gerando" nunca acendia. A mensagem (`[data-testid="assistant-message"]`) traz um `h3.sr-only`
  ("Claude respondeu: ..."), o resumo do raciocínio e a barra de botões; a resposta fica em `.standard-markdown`.
- ChatGPT: os seletores de resposta sumiram do site (por isso "resposta nenhuma" com o OK na tela). A
  resposta está em `[data-chatgpt-selection-message-id]` › `[data-markdown-text-style]`. O parar é um botão
  com rótulo "Stop", sem `data-testid`; ficaram `aria-label` e `title` até o próximo raio-x dizer qual
  (o rótulo agora sai com a origem: `aria-label="..."`, `title="..."` ou `texto="..."`).
- Gemini: `button[aria-label="Parar resposta"]` e `model-response message-content` provados.
- O Claude e o Gemini estavam em português; o ChatGPT, em inglês.
- Não visto ainda: resposta longa, resposta com raciocínio aberto, e o ChatGPT com modelo que raciocina.

## Mapa do código (src/nucleo)

O núcleo não importa Electron nem mexe em HTML; `test/arquitetura.test.ts` falha se isso mudar, e o
`tsconfig` não inclui a lib DOM.

- `tipos.ts`: o contrato. As seis operações do adaptador, plug, crachá, efeitos e envio pendente.
- `estado.ts`: decide o que muda (modo, crachá, plug) e devolve uma lista de efeitos; não executa nada.
- `fila.ts`: fila de aprovação. O envio sai congelado: o que é aprovado é o que a prévia mostrou.
- `marcas.ts`: gera as marcas e acha os blocos e a marca de fim no texto das IAs.
- `vigia.ts`: decide quando a IA de destino terminou (marca, plano B ou tempo máximo).
- `textos.ts`: tudo que a janela escreve pras IAs, num lugar só.
- `nucleo.ts`: o orquestrador que junta tudo (delegar, comparar, aprovar, recusar).
- `custo.ts`: estimativa de tokens (~4 caracteres por token) mostrada em cada envio.

Os falsos dos testes ficam em `test/falsos/`: um relógio virtual (os testes não esperam tempo de
verdade) e um adaptador que simula a IA respondendo.

## Glossário

| Briefing | Código |
|---|---|
| crachá (principal) | `cracha` em `FotoDoEstado`, `passarCracha()` |
| plugar / pausar / desconectar | `plugar()`, `pausar()`, `desconectar()`; `EstadoPlug` |
| fila de aprovação, prévia | `FilaDeAprovacao`, `EnvioPendente.texto` |
| marca | `gerarMarca()`, `aberturaPedido()`, `fechamento()`, `pronto()` |
| detector de fim, plano B | `vigiarAteTerminar()`: `marca`, `parou-sem-marca`, `tempo-esgotado` |
| contexto de entrada | efeito `pedir-contexto-de-entrada`, envios `pedir-contexto` e `contexto` |

## Protocolo (formato proposto, falta aprovar)

A janela gera um código de 4 caracteres por pedido e por destino (sem 0/O/1/I/L). O principal
escreve:

```
[[PEDIDO K7Q2]]
o pedido
[[FIM K7Q2]]
```

A janela leva o pedido pro destino com a instrução de terminar com `[[PRONTO R8W4]]` e traz a
resposta de volta, marcada como dado e não como ordem. Cada código vale um pedido só e está preso
a um destino e a um principal. Trocar o crachá, pausar ou desconectar revoga os códigos envolvidos.

## Custo por envio (tokens estimados, saída dos testes)

- instrução de principal: ~103 (com 2 destinos)
- pedido de contexto de entrada: ~68
- o que a janela acrescenta num pedido: ~24; num resultado: ~22 a 34
