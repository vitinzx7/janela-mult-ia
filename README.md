# Janela Multi-IA

App pessoal em Electron + TypeScript que junta os chats web do Claude, do ChatGPT e do Gemini numa
janela só, cada um com o login do dono e sem API. O briefing completo (decisões, arquitetura,
protocolo e segurança) está em [CLAUDE.md](CLAUDE.md).

## Aviso: termos de uso

A janela escreve e lê os chats por programa, como um robô faria. Funciona, mas vai contra os termos de uso dos
sites (conferido em 16/12/2026; termos mudam, confira os links):

- **OpenAI** ([Termos de Uso](https://www.openai.com/policies/terms-of-use/), em vigor desde 01/01/2026): proíbe
  extrair dados ou respostas de forma automática ou programática.
- **Anthropic** ([Termos do consumidor](https://www.anthropic.com/legal/consumer-terms), seção 3, em vigor desde
  08/10/2025): proíbe acessar os serviços por meios automatizados, como bot ou script, a não ser pela API ou com
  permissão.
- **Google** ([Termos de Serviço](https://policies.google.com/terms), em vigor desde 30/07/2026): proíbe usar meios
  automatizados pra acessar conteúdo desrespeitando as instruções pra robôs das páginas (ex.: `robots.txt`). Não foi
  conferido se a janela cai nisso.

Pra uso pessoal, o risco é a conta ser suspensa ou banida. Esse risco é de quem usa.

## Como usar (o dia a dia)

**Abrir**: "Janela Multi-IA" no menu de aplicativos (instalado por `scripts/instalar-atalho.sh`; pra tirar,
`rm ~/.local/share/applications/janela-multi-ia.desktop`), ou `scripts/janela.sh`. Ele só recompila quando o
código muda. Na primeira vez, faça login em cada site dentro da janela; a sessão fica salva no app (não usa o
perfil do Chrome).

**Onde fica cada coisa**:

- Barra de cima: as fichas dos chats (clique traz pra frente), `+` (abrir mais um), o aviso, **Aprovação** e
  **⚙ Config**. Tudo que existe está na Config; o `⋯` de cada chat é atalho das mesmas ações.
- Cada chat: arrastar pela barra de título, redimensionar pelas bordas, dois toques maximizam. `⋯ – ▢ ×`.
- **Usar uma IA só**: feche (`×`) as outras e maximize a que ficou. Na próxima abertura só ela volta.
- **Trocar o modelo**: Config › Chats › (o chat) › Modelo › "ver modelos", escolha e "usar".
- **Levar uma conversa pra outra IA, na mão**: `⋯ › chat completo` no chat de origem (lê e copia), cole com
  Ctrl+V no outro. `copiar de novo` recopia sem ler outra vez.
- **Juntar IAs**: `⋯ › ligar` num chat e "ligar aqui" no outro (ou Config › Chats › Ligar a). Cada grupo ganha
  uma cor e escolhe o modo na barra de título: **agente** (um mestre ★ pede às outras, com o seu OK na
  Aprovação) ou **memória** (o que um chat conversa chega anexado nos outros quando você clica neles).
- **Comparar**: Config › Comparar › Comparar: uma caixa embaixo manda o mesmo texto pra todos os ligados.

**Se algo der errado**: o log da sessão fica em `.smoke/app.log` (e o da anterior em `.smoke/app.anterior.log`);
ele nunca traz texto das conversas. A bolinha vermelha na ficha diz o que o site parou de mostrar. Em
Config › Avançado tem os testes (adaptadores, anexo, modelos).

## Onde está

| Etapa | O que é | Onde | Estado |
|---|---|---|---|
| 1 | Spike descartável: 3 painéis, login, escrever/enviar, medir RAM | branch `spike/paineis`, tag `v0.1.0-spike` | feito e testado logado |
| 2 | Núcleo com adaptadores falsos e testes | `main`, tag `v0.2.0` | feito |
| 3 | Adaptadores reais e semáforo | `main` | feito: teste logado de 09/11 (00:37) passou nas 3 |
| 3b | Mesa: chats soltos, mais de um por IA | `main` (`npm start`) | feito; usado no teste logado do delegar (09/11) |
| 4 | Plug como linha entre chats, crachá e aprovação | `main` (`npm start`) | feito; usado no teste logado do delegar (09/11) |
| 5 | Delegar de ponta a ponta | `main` | Claude 1 → Gemini 1 passou logado (09/11); falta o critério da v1 (cada IA segura o crachá e delega pras outras duas) e aprovar as marcas |
| 6 | Comparar | `main` (`npm start`) | feito: caixa embaixo da janela (Config › Comparar); falta o teu teste com os sites |
| — | Memória única (modo por grupo) | `main` (`npm start`) | feito; falta o teu teste com os sites |
| — | Modo agente: contexto de entrada por botão | `main` (`npm start`) | feito (`⋯ › passar contexto`); falta o teu teste com os sites |
| — | Uso diário: arrumação lembrada, maximizar, Config com tudo, aba Aprovação, cor por grupo, modelo, chat completo, atalho no menu | `main` | feito; testado no laboratório e, em parte, logado |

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

## v2: coordenador e tarefas (em construção)

O que a v2 vai fazer, em cima de tudo que a v1 já faz:

- **Tarefas**: uma lista, como a do Projects do Claude Code. Cada tarefa é um chat novo na IA que você escolher
  (modelo e força), com um estado à vista: na fila, rodando, aguardando, travou ou pronta.
- **Clicar e entrar**: o chat da tarefa só abre quando você clica. Fechado, não gasta RAM, e a tarefa continua na lista.
- **Boletim**: quando você marca a tarefa como pronta, a janela pede à IA da tarefa um resumo curto, com campos
  fixos (com o seu OK na Aprovação), e junta com o que ela mesma viu (IA, modelo, estado, trocas). As duas partes
  aparecem separadas.
- **Coordenador**: qualquer uma das IAs, trocável como o crachá. Recebe só os boletins, o registro do que você
  aprovou e recusou e o boletim do coordenador anterior; nunca as conversas inteiras. Não faz nada sem o seu OK.
- **Aprovação do coordenador**: pedidos novos aparecem assim que são lidos; `Ler agora` força uma nova leitura da
  última resposta do coordenador sem esperar a próxima varredura automática.
- **Esforço no Gemini**: a janela aplica e confirma o nível de raciocínio pedido; se não confirmar, deixa o pedido
  escrito na caixa sem enviar. Nas outras IAs, a força ainda precisa ser conferida no site.

Constrói em ondas, uma thread por PR, em branches `v2/<letra>-<nome>`. O contrato está no
[CLAUDE.md](CLAUDE.md) ("v2: coordenador e tarefas") e o porquê das decisões em [docs/adr/](docs/adr/README.md).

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

## A mesa (etapa 3b)

`npm start` compila e abre a janela (dados em `~/.config/janela-multi-ia`, separado do spike). A janela é
uma mesa quadriculada; cada chat é um quadro solto com moldura própria:

- Arrastar pela barra de título; redimensionar pelas bordas e cantos; clicar num chat (na barra ou dentro
  da página) traz ele pra frente, sem perder o foco do teclado.
- Na barra de título de cada chat ficam só `⋯ – ×`. O `⋯` abre ali mesmo `ligar`, `★ crachá` e `passar contexto` (no modo
  agente), `chat completo`, `copiar de novo` e `receber memória inteira` (na memória única). `–` esconde (continua gastando RAM; volta pela
  ficha dele na barra de cima); `×` fecha (libera a RAM).
- Na barra de cima: uma ficha por chat, com a bolinha do semáforo (verde: o adaptador acha o que precisa;
  vermelha: com o que falta, ex.: `caixa`, `login`; cinza: carregando), o `+`, que abre ali mesmo as 3 IAs
  pra abrir mais um chat (claude-2, claude-3...), o aviso e o `⚙ Config`.
- O painel da direita, por cima dos chats, tem duas abas, cada uma com um botão na barra de cima:
  **Aprovação** (o que a janela quer mandar por conta própria, com o texto exato; abre sozinha quando chega
  envio, e o botão mostra quantos esperam) e **⚙ Config**. Clicar no botão da aba que já está aberta fecha.
- `⚙ Config` tem **todas as opções** em seções que abrem e fecham: Chats (abrir mais um e, por chat, tudo o que se faz nele: as
  mesmas ações da barra de título e do `⋯`, mais ligar um no outro); Grupos e linhas (o modo de cada grupo, a
  memória, pausar, retomar, desligar); Comparar; e Avançado (testes, esquecer a arrumação, atalhos). Menu que
  abrisse a partir da barra ficaria atrás dos chats (cada chat é uma camada nativa por cima da mesa); por isso
  o `+` e o `⋯` abrem na própria barra, e o resto mora no Config.
- Partida: um chat de cada IA, lado a lado. Chat a mais nasce menor, em diagonal, sem cair exatamente em
  cima de outro. Encolher a janela empurra os chats pra dentro; crescer devolve cada um pro lugar escolhido.
- **Lembra a arrumação**: a janela reabre os mesmos chats, no mesmo lugar, escondidos ou maximizados como
  estavam, com as linhas e os grupos em memória única (o crachá e a memória não voltam; a memória fica só na
  RAM). Fechou um chat? Na próxima abertura ele não volta (não gasta RAM). Fica em `arrumacao.json` na pasta de
  dados; arquivo estragado vale como "sem arrumação" e abre um chat de cada IA. A janela nunca abre maior que a tela.
- **Maximizar**: `▢` na barra de título (ou dois toques nela) faz o chat ocupar a janela toda; `❐` (ou dois
  toques, ou arrastar) restaura.
- **Modelo de cada chat**: `⚙ Config › Chats ›` (o chat) `› Modelo`: "ver modelos" abre o seletor do site
  (clique de verdade), lê as opções e fecha; depois escolha na lista e "usar". A janela confere a troca pelo
  botão do seletor ou, quando ele não diz o modelo (o do ChatGPT), abrindo de novo e vendo o que ficou marcado.
  Nunca envia nada. Seletores medidos em 09/11: Claude `[data-testid=model-selector-dropdown]`, ChatGPT
  "Select ChatGPT model" (os modelos são os itens de rádio do menu), Gemini "Abrir seletor de modo" (sem
  aria-haspopup; o rótulo é em português).
- **Cor por grupo**: cada grupo ganha uma cor com nome (violeta, amarelo, rosa...). Ela aparece no contorno de
  cada chat do grupo, no traço embaixo da ficha na barra, no cartão do grupo na Config ("Grupo violeta") e no
  plug. A cor fica estável enquanto o grupo cresce: quem entra herda; ao juntar dois grupos, fica a da maioria;
  ao partir, o pedaço maior fica com a cor.
- **O plug**: um cabo pendurado na cor do grupo, com um plugue em cada ponta, encaixado na borda dos dois
  chats (do lado virado pro outro). O cabo aparece no vão entre os chats; o plugue na borda aparece sempre.
  Linha pausada: tracejada e apagada.
- **Agente | memória à vista**: todo chat em grupo mostra a chave `agente | memória` na barra de título; um
  clique troca o modo do grupo inteiro.
- Em `⚙ Config › Avançado › Testes`: "Testar adaptadores" roda as operações em cada chat aberto (menos anexar) e gasta
  1 mensagem por chat; "Testar anexo" não envia nada (ver "Teste do anexo" abaixo); "Medir modelos" abre o
  seletor de modelo de cada chat com um clique de verdade, lê as opções e fecha com Esc, sem enviar nada e sem
  tocar em botão de assinatura (no log, `MODELOS <chat> {...}`: é a medição pra escolher o modelo pela
  janela). O resultado de cada chat aparece ali.

Como foi medido (Electron 45, mouse e teclado de verdade simulados com XTest no Xvfb):

- A página que recebe o aperto do mouse continua recebendo o arrasto até soltar, mesmo com o cursor em
  cima de outro chat. Por isso cada moldura cuida do próprio arrasto, sem camada por cima.
- A barra de título fica na camada do chat (uma página local pequena por chat, a moldura), senão um chat
  de trás cobriria o título do da frente. Com `--process-per-site`, todas as molduras dividem um processo:
  5 molduras custam +5 MB, contra +330 MB com um processo cada. Efeito colateral: dois chats do mesmo site
  também dividem um processo (sites diferentes continuam separados).
- Trazer pra frente reempilha a view do chat; o texto digitado depois do clique chega no chat certo.

- `src/adaptadores/seletores.ts`: todos os seletores dos 3 sites, cada um com a origem anotada. Caixa,
  parar e resposta vieram do raio-x de 09/11 (página real, logado). A resposta é lida em dois níveis:
  a última mensagem da IA e, dentro dela, só os blocos de texto.
- `src/janela/`: processo principal (`main.ts`), a mesa (`mesa.ts`: geometria e ordem, testada sem
  Electron), IPC validado da mesa e das molduras, segurança das páginas, semáforo, teste dos adaptadores.
- `src/interface/`: a mesa (`index.html`, `ui.ts`) e a moldura de cada chat (`moldura.html`, `moldura.ts`).
- `npm run test:electron`: roda as operações no Chromium de verdade contra páginas falsas locais, num monitor
  virtual (Xvfb). Força o X11 (`--ozone-platform=x11`): no Pop!_OS com Wayland o Electron ignora o monitor
  virtual e abriria as janelas do teste na tela de verdade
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

Pra rodar: `npm start 2>&1 | tee .smoke/app.log`, esperar as 3 bolinhas verdes, abrir `⚙ Config › Avançado › Testes`,
clicar em "Testar adaptadores" e esperar o resultado das 3 ali (até uns 3 min se uma falhar). O teste vai uma IA por vez
(o foco e o teclado são do chat testado), então uma que falha segura as seguintes até o tempo esgotar.

### O que o raio-x mediu (2026-11-09)

- Claude: o parar é `button[data-testid="chat-input-stop"]`; nenhum candidato antigo batia, então o
  "gerando" nunca acendia. A mensagem (`[data-testid="assistant-message"]`) traz um `h3.sr-only`
  ("Claude respondeu: ..."), o resumo do raciocínio e a barra de botões; a resposta fica em `.standard-markdown`.
- ChatGPT: os seletores de resposta sumiram do site (por isso "resposta nenhuma" com o OK na tela). A
  resposta está em `[data-chatgpt-selection-message-id]` › `[data-markdown-text-style]`. O parar é um botão
  com rótulo "Stop", sem `data-testid`; o teste das 00:37 mostrou que o rótulo vem do `aria-label` (o
  rótulo agora sai com a origem: `aria-label="..."`, `title="..."` ou `texto="..."`).
- Gemini: `button[aria-label="Parar resposta"]` e `model-response message-content` provados.
- O Claude e o Gemini estavam em português; o ChatGPT, em inglês.
- Não visto ainda: resposta longa, resposta com raciocínio aberto, e o ChatGPT com modelo que raciocina.

### Teste do anexo (logado em 09/11: o colar funciona nos 3)

Medição pra "memória única": dá pra anexar um arquivo na caixa de cada site pelo programa, sem enviar?

- "Testar anexo" (`⚙ Config › Avançado › Testes`) **não envia nada**. Em cada chat aberto: abre conversa nova, cria um
  `anexo-xxxxxx.txt` com uma frase de teste e tenta três jeitos, nesta ordem, parando no primeiro que
  faz o nome do arquivo aparecer na página: `colar` (finge um Ctrl+V com o arquivo), `soltar` (finge
  arrastar o arquivo pra caixa) e `input` (põe o arquivo no `<input type="file">` da página).
- O arquivo fica na caixa, sem enviar. O site já sobe o arquivo pro servidor dele quando anexa (é o
  que acontece quando você anexa na mão). Pra limpar, tire o anexo ou abra outra conversa.
- No log: `ANEXO <chat>: <jeito> - ...` com o resultado; `ANEXO <chat> <jeito>: ...` com cada tentativa
  (se a página tratou o evento, quanto tempo o nome levou pra aparecer, onde apareceu, só estrutura);
  e os inputs de arquivo da página, com o que cada um aceita.
- No Chromium com páginas falsas (`npm run test:electron`) os três jeitos funcionam: o arquivo nasce no
  mundo isolado e o JavaScript da página lê o conteúdo inteiro. Se cada site aceita, só o teste logado diz.

O que o teste logado mostrou (2 rodadas, mesmo resultado):

- O `colar` anexou nos 3 sites, com o nome aparecendo entre 0,3 e 0,6 s. A caixa não ganhou texto: o
  arquivo virou anexo, não texto colado. O Vitin viu o arquivo em cada caixa, e nada foi enviado.
- Os 3 trataram o evento (chamaram `preventDefault`). Nenhum barrou o evento sintético (`isTrusted` falso).
- Onde o anexo aparece: Claude `[data-testid="file-thumbnail"]`, com o botão de tirar
  `[data-cds-attachment-remove]`; ChatGPT dentro de `[data-composer-attachments]`, com uma barra de
  progresso enquanto sobe; Gemini `uploader-file-preview` › `gem-attachment`, com a classe `loading`
  enquanto sobe (ali o nome só aparece no tooltip e no botão de fechar).
- Quando o nome apareceu, o ChatGPT e o Gemini ainda estavam subindo o arquivo.
- Reserva, se o colar parar: o Claude e o ChatGPT têm input de arquivo que aceita .txt (`accept=""`). O
  Gemini não tem input na página antes de clicar em anexar; a reserva dele seria o soltar (não medido no site).

### Ler a sua mensagem (logado em 09/11: passou nos 3)

Outra medição pra memória única: o histórico precisa das suas mensagens, não só das respostas.

- O "Testar adaptadores" ganhou o passo `ler-pergunta`: depois da resposta, lê a sua última mensagem e
  confere, linha a linha, se é o texto que o teste enviou. Se vier diferente, o que leu vai pro log
  (é o texto do teste, não conversa sua).
- Seletores tirados do raio-x de 09/11: Claude `[data-testid="user-message"]`, ChatGPT
  `[data-user-message-bubble]`, Gemini `user-query` › `.query-text-line` (o `user-query` traz um rótulo
  escondido que repete o texto; por isso só as linhas).
- No teste logado de 09/11 o `ler-pergunta` passou no Claude, no ChatGPT e no Gemini, e a memória única
  guardou 7 trocas sem nenhuma ficar sem a sua mensagem.
- No Gemini, linha vazia na pergunta some na leitura (nas páginas falsas; no site, não medido).

## As linhas (etapa 4)

Do jeito do desenho: cada linha é um plug entre dois chats, e chats ligados formam um grupo.

- **Ligar**: `⋯ › ligar` num chat, depois `ligar aqui` no outro (`cancelar` desiste). A linha aparece na
  mesa, no vão entre os dois. Quem já está ligado mostra `já ligado`.
- **Crachá**: `⋯ › ★ crachá` num chat com linha faz dele o mestre do grupo dele (aparece `★ mestre`). Cada grupo
  tem o seu mestre e trabalha sozinho.
- **Aprovação** (botão na barra; abre sozinha quando chega algo pra aprovar): o texto exato que vai ser
  colado, os tokens estimados, `Aprovar` e `Recusar`. Na **⚙ Config** ficam os grupos, com `pausar`/`retomar` e
  `desligar` em cada linha (dentro de "Linhas", que abre e fecha).
- **O fio**: a cada 2 s a janela lê a última resposta de cada mestre procurando blocos de pedido. Cada
  bloco vira um envio na fila; aprovado, vai pro chat do outro lado; a resposta volta pra fila, e
  aprovada, chega no mestre.
- Quando não dá pra mandar (ex.: sem caixa de texto), o motivo aparece na barra e no painel, e o envio
  continua na fila.
- A linha só aparece no vão entre os chats: se dois chats se encostam ou se cobrem, ela fica escondida
  atrás deles (o chat é uma camada nativa por cima da mesa).

Regras (as com * foram decididas na construção e estão no CLAUDE.md pra confirmar):

- Só troca mensagem quem está ligado direto por uma linha ativa; o mestre pede só pra quem encosta nele.*
- Ligar alguém ao mestre abre conversa nova nesse alguém. O contexto de entrada só vai quando você pede:
  `⋯ › passar contexto` nesse chat (ou Config › Chats › Agente); o pedido entra na Aprovação.
- Pausar a linha segura os envios nos dois sentidos; desligar revoga os códigos e descarta o que era
  entre os dois.*
- Ligar dois grupos que têm mestre: fica o mestre do grupo de onde a linha saiu.*
- Chat que fica sem linha perde o crachá.*

## Comparar (etapa 6)

Escrever uma vez e mandar pra todos os chats ligados, pra comparar as respostas lado a lado.

- Ligar: `⚙ Config › Comparar › Comparar`. Aparece uma caixa embaixo da janela, e os chats sobem pra caber.
- Vai pra quem tem pelo menos uma linha ativa, fora os grupos em memória única (lá não tem caixa única). A
  caixa mostra pra quem vai. `Ctrl+Enter` ou "Enviar" mandam; digitar e enviar já é o seu OK, então não passa
  pela Aprovação.
- O texto só sai da caixa quando o envio dá certo; se algum chat falhar, o aviso diz qual e o texto fica.
- "sair do comparar" (na caixa) ou `Config › Comparar › Delegar` voltam: a caixa some e os chats voltam pro lugar.
- O que você escreve na caixa de cada IA continua só nela.

## Memória única (testada logada em 09/11)

Os chats de um grupo "viram um só": o que você conversa com um chega nos outros, anexado, sem enviar.

- **Ligar**: ligue os chats com linhas, como no delegar. Em `⚙ Config › Grupos e linhas`, cada grupo tem a
  chave `Agente | Memória única`. O grupo perde o crachá, e cada chat dele mostra `memória` na barra de título.
- **Guardar**: converse direto no site, como sempre. Quando a resposta termina (2 a 4 s depois de parar de
  gerar), a janela guarda a troca: a sua mensagem e a resposta.
- **Levar**: clique em outro chat do grupo. O que ele ainda não viu vai anexado na caixa como
  `memoria-xxxxxxxx.txt`, **sem enviar**, e a barra avisa quantas trocas e quantos tokens. Você escreve e
  envia; o anexo vai junto. Se você já estava nesse chat quando a troca terminou, o anexo chega sozinho.
- Só vai o que falta (escolha do Vitin em 09/11): o que um chat já levou não vai de novo, e a troca dele mesmo
  não volta pra ele. Cada arquivo diz qual parte é ("parte 2: continua das partes anteriores"). Linha
  pausada não repassa.
- **Chat completo**: `⋯ › chat completo` (em qualquer chat, ou Config › Chats › Conversa) lê a conversa aberta
  inteira, rolando a página até o começo e voltando, e **copia pra área de transferência**, pra você colar onde
  quiser (o jeito manual). `copiar de novo` recopia o último lido na hora, sem ler tudo outra vez. Se o chat está
  num grupo em memória única, as trocas também entram na memória do grupo, antes do que foi guardado depois (ler
  de novo não repete). A área de transferência é do sistema: qualquer programa aberto pode ler o que está nela.
  No log, `CONVERSA <chat> {...}` com contagens e estrutura, nunca o texto.
- **Receber memória inteira** (da memória pro chat): `⋯ › receber memória inteira` num chat do grupo anexa tudo
  o que o grupo guardou (inclusive as trocas dele), sem enviar. É pra quando você abre conversa nova nele ou a IA se perde. Depois volta a ir só o que falta.
- **Ver, copiar e limpar**: no grupo em memória única, `⚙ Config › Grupos e linhas` tem "Memória (N trocas
  guardadas)". Aberta, mostra o texto guardado (pra conferir sem abrir o arquivo no site: o Gemini não abre
  o .txt anexado), "copiar" e "limpar memória", que pede confirmação e faz o próximo anexo começar do zero.
- A memória mora nos chats do grupo que estão abertos: chat novo ligado ao grupo recebe tudo o que eles
  guardaram, e fechar um chat apaga só as trocas dele. Pra outro contexto: "limpar memória", ou um grupo
  novo só com chats novos (cada grupo tem a sua memória).
- Fica só na memória do programa: fechar a janela apaga tudo.

Limites conhecidos:

- O que um chat conversou antes de entrar no grupo (ou antes de ligar o modo) não entra sozinho: use
  `⋯ › chat completo`. A leitura rola a página porque o Claude só desenha as mensagens perto da tela e o
  Gemini só carrega as antigas quando a conversa sobe; nas páginas falsas leu as 20 trocas nos 3, nos sites
  ainda não foi medida.
- Se você tirar o anexo antes de enviar, a janela conta como enviado e não manda de novo.
- Abrir outra conversa que já existia num chat do grupo não vira troca nova: a janela vê pelo endereço que a
  conversa mudou e só marca o que está na tela (se a IA gerar depois, aí é troca). Mas uma conversa nova não
  recebe a memória sozinha: use `⋯ › receber memória inteira`.
- Imagem não vai: a memória leva só o texto das trocas (arquivos automáticos estão fora da v1).

No log, `MEMÓRIA: N troca(s) guardada(s), M sem a sua mensagem` a cada troca guardada (só contagens, nunca o
texto), e `AVISO Memória anexada em ...` a cada anexo. M acima de 0 quer dizer que a leitura da sua mensagem falhou.

## Mapa do código (src/nucleo)

O núcleo não importa Electron nem mexe em HTML; `test/arquitetura.test.ts` falha se isso mudar, e o
`tsconfig` não inclui a lib DOM.

- `tipos.ts`: o contrato. As operações do adaptador, chat, linha, grupos, efeitos e envio pendente.
- `estado.ts`: decide o que muda (modo, linhas, grupos, mestres) e devolve uma lista de efeitos; não executa nada.
- `fila.ts`: fila de aprovação. O envio sai congelado: o que é aprovado é o que a prévia mostrou.
- `marcas.ts`: gera as marcas e acha os blocos e a marca de fim no texto das IAs.
- `vigia.ts`: decide quando a IA de destino terminou (marca, plano B ou tempo máximo).
- `textos.ts`: tudo que a janela escreve pras IAs, num lugar só.
- `nucleo.ts`: o orquestrador que junta tudo (delegar, comparar, aprovar, recusar, memória única).
- `memoria.ts`: as trocas da memória única, o que cada chat já tem e quando uma troca terminou.
- `custo.ts`: estimativa de tokens (~4 caracteres por token) mostrada em cada envio.

Os falsos dos testes ficam em `test/falsos/`: um relógio virtual (os testes não esperam tempo de
verdade) e um adaptador que simula a IA respondendo.

## Glossário

| Briefing | Código |
|---|---|
| crachá (principal, mestre) | `grupos[].mestre` em `FotoDoEstado`, `passarCracha()` |
| plug (linha) / pausar / desligar | `ligar()`, `pausarLinha()`, `retomarLinha()`, `desligar()`; `Linha`, `EstadoLinha` |
| grupo | `FotoDoEstado.grupos`: chats ligados entre si, um mestre por grupo |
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
a um destino e a um mestre. Trocar o crachá, desligar a linha ou fechar o chat revoga os códigos envolvidos;
pausar a linha só segura os envios.

## Custo por envio (tokens estimados, saída dos testes)

- instrução de mestre: ~106 (com 2 destinos)
- pedido de contexto de entrada: ~68
- o que a janela acrescenta num pedido: ~24; num resultado: ~22 a 34
