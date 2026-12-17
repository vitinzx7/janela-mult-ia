# Janela Multi-IA

Programa pessoal (não vou distribuir) que junta os chats web do Claude, do ChatGPT e do Gemini numa janela só, cada um com o meu login. Só assinatura, pelas páginas de chat de verdade. Nada de API.

Máquina: Pop!_OS (Linux), 5,5 GB de RAM.

Este arquivo tem duas partes: a v1 (a mesa, logo abaixo) e a v2 (coordenador e tarefas, na seção "v2: coordenador e tarefas"). O porquê das decisões da v2 fica em `docs/adr/`.

## Decisões fechadas
- Electron + TypeScript (strict). Uma janela que é uma mesa: cada chat é um quadro solto, que eu arrasto, redimensiono, sobreponho e trago pra frente. Não são painéis lado a lado. Pode haver mais de um chat da mesma IA. As 3 IAs já na v1.
- Chat pode ser escondido (continua gastando RAM) ou fechado (libera RAM e sai da conexão).
- Modos da v1: **delegar** (o principal) e **comparar**. Mesa redonda (IAs se vendo ao vivo) fica fora.
- Tudo que a janela manda por conta própria (bloco de delegação, resultado, contexto de entrada) mostra prévia e espera meu OK. O que eu digito e envio já é o meu OK.
- **Crachá**: "principal" (o mestre) é um papel, não uma IA fixa. Eu passo o crachá com um clique. Quem está com ele escreve os pedidos pras outras.
- **Grupos**: chats ligados entre si (direto ou por outros) formam um grupo. Cada grupo trabalha sozinho e tem o próprio mestre: um crachá por grupo.
- **Plug**: é uma linha que eu ligo entre dois chats na mesa. Só troca mensagem quem está ligado por uma linha; chat sem linha é chat normal. Eu ligo e desligo as linhas na mão.
- Ligar alguém ao mestre abre conversa nova nesse alguém, e o mestre manda o contexto de entrada: tudo no comparar, só o necessário no delegar (quem decide quanto é ele). Pausar a linha mantém as conversas e para de repassar. Desligar faz a próxima ligação ao mestre abrir conversa nova. (No modo agente, o contexto de entrada passou a ser por botão: ver "Modos por grupo".)
- Feito na construção, falta eu confirmar: o mestre delega só pra quem encosta nele; pausar e desligar valem pra linha; ligar dois grupos que têm mestre deixa o mestre do grupo de onde a linha saiu; chat que fica sem linha perde o crachá.
- **Comparar**: escrevo uma vez na caixa da janela e vai pros plugados. Comparo olhando os painéis. O que escrevo na caixa de cada IA fica só nela. (Feito em 09/11: a caixa fica embaixo da janela, ligada em Config › Comparar; não vai pra grupo em memória única.)
- Arquivos (imagem, vídeo) entre chats: na mão na v1. Automático depois, como operação nova nos adaptadores.

## Modos por grupo (pedido em 09/11/2026)
Cada grupo escolhe o seu modo.
- **Agente** (o delegar de hoje): o contexto de entrada só vai quando eu apertar "passar contexto". Não sai sozinho quando o grupo ganha o primeiro mestre. (Feito em 09/11: `⋯ › passar contexto` no chat ligado ao mestre, ou Config › Chats › Agente; o pedido entra na Aprovação.)
- **Memória única**: os chats do grupo "viram um só", como no Hermes (troca de IA sem perder contexto). A janela grava num arquivo do grupo tudo o que eu converso com qualquer chat dele: minhas mensagens e as respostas (não é diário de decisões). Quando eu clico em outro chat do grupo, a janela anexa esse arquivo na caixa dele, sem enviar; eu digito, envio, e o anexo vai junto. Dá pra tirar o anexo antes de enviar. Só anexa se tiver coisa nova que aquele chat ainda não viu. Plano B, se anexar não der num site: o histórico escrito na caixa, sem enviar.
- Rejeitado: copiar cada troca automaticamente pros outros chats (gasta assinatura) e, neste modo, a caixa única da janela.
- A lógica fica no núcleo (decidido em 09/11). Cada troca (minha mensagem + a resposta) é guardada quando a resposta termina, porque o Claude parece deixar na página só o pedaço visível da conversa.
- Medido em 09/11: anexar pelo programa funciona nos 3 sites (o jeito "colar", sem enviar), e a leitura das minhas mensagens também (`ler-pergunta` passou nos 3).
- Decidido em 09/11: o arquivo leva só o que o chat ainda não tem, e diz qual parte é. O menu `⋯` do chat tem "receber memória inteira" (da memória pro chat), que anexa tudo o que o grupo guardou (pra conversa nova ou IA perdida).
- Feito na construção, falta eu confirmar: no Config, cada grupo em memória única mostra o texto guardado e tem "limpar memória" (com confirmação), pra começar outro contexto. O que um chat conversou antes de entrar no grupo não entra sozinho.
- Decidido em 09/11: conversa antiga entra pelo `⋯ › chat completo`, copiada palavra por palavra da página (não resumo). A leitura rola a página; no log, só contagens. O chat completo vale em qualquer chat: copia pra área de transferência (o jeito manual), guarda o último pra "copiar de novo" e, em memória única, também guarda na memória do grupo.
- Decidido em 09/11: imagens e arquivos entre chats continuam manuais por enquanto (o Vitin quer começar a usar assim).
- Feito na construção, falta eu confirmar: memória única não tem mestre (ligar o modo tira o crachá do grupo); chat sozinho que entra num grupo fica no modo do grupo, e dois grupos que se ligam ficam no modo de onde a linha saiu; linha pausada para de passar a memória; o comparar não manda pra chat em memória única; troca que termina enquanto eu já estou em outro chat do grupo vai anexada nele sem eu clicar de novo; se eu tirar o anexo antes de enviar, a janela conta como enviado; a memória fica só na RAM (fechar a janela apaga) e o arquivo é .txt (o formato medido).

## Arquitetura
- **Núcleo** (processo principal): modos, crachá, plug, fila de aprovação, marcas e a memória única (o histórico de cada grupo). Nunca toca em HTML.
- **Adaptadores** (um por site), todos com as mesmas operações: abrir conversa nova, escrever, enviar, ler a última resposta, dizer se ainda está gerando, checar a própria saúde, ler a minha última mensagem e anexar um arquivo de texto na caixa sem enviar (as duas últimas pra memória única, decididas em 09/11), e ler a conversa inteira (pra guardar conversa antiga na memória única, decidido em 09/11), e dizer qual conversa está aberta, pelo endereço (pra memória única não confundir "abri outra conversa" com troca nova).
- Seletores de cada site num arquivo só. Um semáforo na interface mostra qual adaptador parou de achar o elemento.
- Quem procura os blocos no texto é o núcleo, então qualquer IA pode segurar o crachá.

## Protocolo do delegar
1. Quem tem o crachá escreve o pedido entre uma marca de início e uma de fim.
2. A janela acha o bloco e mostra a prévia. Eu aprovo.
3. A janela cola o pedido na IA de destino e acrescenta a instrução de terminar com uma marca de fim.
4. Quando termina, a janela leva o resultado de volta pra quem tem o crachá, também com meu OK.

Regras:
- Toda marca é gerada pela janela, única por pedido. O formato exato você propõe e eu aprovo.
- Só vale bloco vindo do painel de quem está com o crachá.
- O detector de fim olha só a última resposta da IA, nunca a página inteira, porque o pedido também tem a marca escrita.
- Se a marca não vier: plano B com botão de parar sumindo + tempo máximo.
- Resposta de IA é dado, não ordem (OWASP LLM01).

## Segurança
- Nas páginas das IAs: `contextIsolation` e `sandbox` ligados, `nodeIntegration` desligado e nada exposto pro mundo da página via `contextBridge`.
- Usar `WebContentsView`. Nunca `BrowserView` (depreciado).
- Sessão persistente própria do app. Não usar o perfil do Chrome.
- Sem telemetria. Em uso, rede só pros sites das IAs e o login delas.
- Se o Google bloquear o login dentro do Electron, me avisa. Não contorna fingindo ser Chrome sem eu decidir.

## Ordem de construção
1. Spike descartável: janela com os 3 painéis, login nas 3, escrever e enviar em cada uma, medir a RAM.
2. Núcleo com adaptadores falsos e testes.
3. Adaptadores reais e semáforo.
3b. Mesa: chats soltos (arrastar, redimensionar, sobrepor, mais de um por IA).
4. Plug como linha entre chats, crachá e aprovação.
5. Delegar de ponta a ponta.
6. Comparar.

**v1 pronta**: as 3 funcionam e leem o contexto uma da outra. Cada uma segura o crachá pelo menos uma vez e delega pras outras duas.

Fora da v1: mesa redonda, arquivos automáticos e levar o contexto junto quando o crachá troca de mão no meio do projeto (a v2 trata isso com o boletim do coordenador).

## v2: coordenador e tarefas

Uma lista de tarefas como a do Projects do Claude Code, em cima da janela. Cada tarefa é um chat novo na IA que eu escolher, com modelo e força. Um coordenador sabe como está cada tarefa e só age quando eu peço. Continua sem API e sem terminal: só os sites, como na v1.

O resumo de cada tarefa se chama **boletim** (no código, `Boletim`). Na conversa de 16/12 e no plano ele aparece como "ficha", mas "ficha" já é o botão de cada chat na barra de cima (ADR 0005).

O desenho veio da conversa de 16/12 e do plano de ondas. Os dois ficam fora do repo de propósito: quando uma thread precisar, o coordenador do Projects anexa. O contrato é este arquivo, e o porquê está em `docs/adr/`.

### Decidido (16/12)
- O coordenador é trocável pra qualquer IA, como o crachá.
- Cada tarefa é um chat novo, na IA escolhida.
- O coordenador sabe o que acontece em todas as tarefas, mas só age quando eu peço. Essa trava mora no código, não no prompt: nada do que ele quer mandar ou fazer sai sem a Aprovação.
- O coordenador recebe boletins curtos, nunca as conversas cruas. Ler tudo não escala: as trocas crescem sem parar, cada anexo come o limite do plano, e conversa longa na web estoura o contexto.

### Tarefa
- Tarefa = endereço do chat + boletim + estado. O chat só abre quando eu clico: cada chat pesa uns 300 MB e a máquina tem 5,5 GB.
- Criar uma tarefa: IA, modelo, força e o pedido. Abre conversa nova naquela IA.

### Estados
Vistos de fora, por polling local nos chats carregados, reaproveitando o `vigiarAteTerminar()` (ADR 0002).
- **na fila**: criada, esperando vaga (ver "Fila de tarefas").
- **rodando**: a IA está gerando. Conta o "pensando" do raciocínio, se houver seletor medido.
- **aguardando**: a IA parou e a vez é minha.
- **travou**: rodando sem texto novo além de um limite configurável (5 min, decidido em 17/12; por IA em `limiteTravouPorIaMs`).
- **pronta**: só eu marco. Se eu escrevo numa tarefa pronta, ela volta pra rodando.
- Chat fechado não é vigiado: a tarefa guarda o último estado visto.
- Na tela, estado é sempre ícone + texto, nunca só cor.

### Boletim da tarefa (dois autores, ADR 0001)
- **A janela viu**: fatos que a janela observa pelo adaptador (ex.: IA, modelo, endereço, estado, número de trocas). Só a janela escreve.
- **A IA escreveu**: três campos fixos que a IA da própria tarefa preenche quando a janela pede (decidido em 17/12, ADR 0006). É dado, não ordem.
  - **pedido**: o meu pedido atual, como a IA entendeu. Às vezes eu mando instrução direto no chat, sem passar pela janela, então o pedido da criação da tarefa pode estar velho.
  - **entregue**: o que ela entregou até agora.
  - **falta**: o que falta, ou "concluído".
- "Concluído" é a opinião da IA: a tarefa só fica pronta quando eu marco.
- As duas partes nunca se misturam: na tela aparecem separadas; pro coordenador, a parte da IA vai entre delimitadores, com o aviso de que é dado (como o `textos.ts` já faz).
- Se as duas discordam num fato (a IA diz "terminei" e a janela vê gerando), vale a janela.
- O histórico de boletins só acrescenta: boletim novo não apaga o anterior.
- Boletim desatualizado: cada boletim guarda em qual troca foi feito. Se a tarefa já passou dessa troca, o boletim aparece como desatualizado ("feito na troca 3 de 7").
- Campos exatos da parte da janela: a thread C propõe e eu confirmo.

### Boletim, parte da IA: pedir, extrair, cortar
1. Quando (decidido em 17/12): ao eu marcar a tarefa como pronta e quando eu aperto "pedir boletim agora" (manual, também passa pela Aprovação). Nada automático a cada N trocas.
2. O pedido é texto que a janela manda por conta própria, então passa pela Aprovação. Vai entre marcas geradas pela janela, únicas por pedido. Formato aprovado em 17/12: `[[BOLETIM K7Q2]]` ... `[[FIM K7Q2]]` (o código muda a cada pedido), com os campos `pedido:`, `entregue:` e `falta:`. Definido em `src/nucleo/marcas.ts` e `boletim.ts`.
3. A janela extrai só da última resposta, nunca da página inteira (o pedido também tem a marca escrita), e só bloco com marca que ela emitiu.
4. Cada campo e o boletim todo têm tamanho máximo. Passou, corta e diz que cortou: o campo termina com ` [cortado pela janela]` (aprovado em 17/12).
5. Na tela do chat, o bloco do boletim some e o resto da resposta fica. Só some bloco com uma marca que a janela emitiu. Some com altura zero e transparente, nunca com `display:none`, porque senão o `innerText` perde o bloco e a janela não consegue extrair o boletim. No lugar aparece a nota "Boletim guardado pela janela". Código em `src/adaptadores/esconder-boletim.ts`.
6. Custa uma mensagem do plano daquela IA e suja o chat uma vez, no fim.

### Coordenador
- Recebe só: o meu objetivo, os boletins das tarefas, o registro de decisões e o boletim do coordenador anterior. Vai anexado do jeito que a memória única já anexa (arquivo na caixa, sem enviar).
- **Registro de decisões**: a janela monta a partir da Aprovação (o que eu aprovei e recusei). Quem escreve é a janela, não uma IA.
- **Fora das linhas** (decidido em 17/12, ADR 0007): o coordenador e os chats de tarefa não entram em linhas nem em grupos da v1. O coordenador tem crachá próprio, um por janela, separado do crachá de grupo. Só recebe o crachá um chat aberto, sem linha e que não é de tarefa.
- **Pedir tarefa nova**: o coordenador escreve um bloco `[[TAREFA K7Q2]]` ... `[[FIM K7Q2]]` com `ia:`, `modelo:`, `força:` e `pedido:` (o código vale enquanto aquele chat tiver o crachá). A janela lê só a última resposta dele; cada bloco vira um item na Aprovação e a tarefa só é criada com o meu OK. Formato proposto na G: falta eu aprovar.
- **Boletim do coordenador**: o objetivo, escrito por mim, mais plano, prioridades e perguntas sem resposta, escritos pelo coordenador que sai, na hora de passar o crachá. Vem no mesmo bloco do boletim da tarefa (`[[BOLETIM X]]`), com os campos `plano:`, `prioridades:` e `perguntas:` (400 caracteres cada, 1000 no total). Esses campos são a proposta do plano: falta eu confirmar.
- **Troca de crachá**: a janela pede o boletim ao coordenador que sai (Aprovação), espera a resposta e monta o pacote do novo: objetivo, boletim do anterior, registro e boletins das tarefas. O pacote também passa pela Aprovação e vai num arquivo anexado na caixa, numa conversa nova, sem enviar. Nunca a conversa do antigo.
- **Coordenador que cai** (decidido em 17/12): se o que sai não escrever o boletim (recusei o pedido, o chat fechou ou ele respondeu sem o bloco), o novo recebe o último boletim guardado, marcado como guardado, mais as decisões do registro que vieram depois dele.
- **Atualizar**: um botão na aba Tarefas manda pro coordenador atual só o que mudou desde o último pacote (boletins novos e decisões), também anexado e pela Aprovação.
- Por enquanto tarefas, boletins e registro ficam só na RAM, como a memória única: fechar a janela apaga.

### Fila de tarefas
- Limite de 2 tarefas rodando ao mesmo tempo (decidido em 17/12). Rodando e travou ocupam vaga (travou ainda está gerando no site). Passou do limite, a tarefa nova fica na fila e abre sozinha quando vagar.
- Se a tarefa não conseguir abrir (o site não carregou, o login caiu), ela volta pra fila e a janela tenta de novo em 30 s, dobrando a espera a cada falha seguida, até 10 min.
- Chat rodando não é descarregado; só depois que para de gerar.
- Não é a fila de aprovação (`fila.ts`). No código, as duas não podem virar a mesma coisa.

### Segurança da v2
- A Aprovação é a trava: o coordenador não executa nada sem o meu OK.
- Texto vindo de IA entra na interface como texto puro (`textContent`), nunca como HTML.
- O boletim limita o envenenamento de memória: campo fixo, tamanho máximo, e a parte da IA nunca vira instrução. Busca: *memory poisoning*, OWASP ASI06.
- O polling fala só com as páginas abertas. Continua valendo: rede só pros sites das IAs e o login delas.

### Regra das cores
Nas minhas palavras: "o designer das cores precisam ser melhores e suave e em tons unicos e padroes porque voce colocou tudo laranja e azul ficou estranho."
- Na prática: paleta suave, poucos tons, e sempre o mesmo tom pra mesma função. Nada de acentos fortes disputando a tela (o laranja com o azul de hoje).
- Estado nunca só por cor: ícone + texto.
- Decidido em 17/12: a paleta nova vale só pra tela de tarefas por enquanto (em `painel.css`, presa em `#pagina-tarefas`). O `tokens.css` do resto do app não mudou.

### Ordem de construção da v2
A próxima onda só começa depois do meu merge na anterior. No máximo 3 threads ao mesmo tempo.
1. Lint, formatação e CI (A) e este contrato com os ADRs (B).
2. Núcleo: tarefa, boletim e estados, testados com o adaptador falso e o relógio falso de `test/falsos/` (C). Design da tela de tarefas, em HTML estático em `docs/design/` (H).
3. Estado visto de fora e "travou" (D); parte da IA no boletim: pedir, extrair, cortar (E); tela de tarefas (F).
4. Coordenador: registro, boletim dele, troca de crachá e fila (G). A integração no `nucleo.ts` e no `main.ts` é só dela.
5. Meu teste logado com 3 tarefas reais e a RAM medida com 2 tarefas rodando e o coordenador aberto.

### Como as threads da v2 trabalham
- Uma thread, um PR, numa branch `v2/<letra>-<nome>` (ex.: `v2/c-tarefas`), com PR pra `main` (ADR 0003). A thread mexe só nos arquivos dela; se precisar de outro, para e me avisa.
- A `main` é o que eu uso no dia a dia: todo PR deixa o app rodando.
- Nada logado: nenhuma thread testa com as minhas contas. O que depende do site real vira lista de testes no PR.
- Onde este arquivo ou o plano diz que eu decido, a thread para e pergunta antes de seguir.
- Todo PR traz: o que mudou, por quê, o que rodou (`npm run check`, `npm run typecheck` e `npm test`, os mesmos do CI), a lista de testes logados pra mim e as decisões pendentes.
- Commits: Conventional Commits em português (`feat(nucleo): ...`, `docs: ...`), um por mudança lógica. Título curto e um corpo breve (2 ou 3 linhas: o que mudou e por quê), que é o que aparece no "Extended description" do squash. Autor: eu, com o mesmo nome e e-mail dos commits da `main`. Sem `Co-Authored-By` e sem `Claude-Session`.
- Merge: eu faço, com squash, e escrevo a mensagem final (ADR 0004).
- Continua valendo: antes de mudar a arquitetura, pergunta.

### Em aberto (eu decido)
| O quê | Até quando |
|---|---|
| Campos da parte da janela no boletim (a C propõe) | na C |
| Campos do boletim do coordenador (a G propõe plano, prioridades e perguntas) | no PR da G |
| Formato do bloco `[[TAREFA]]` (a G propõe ia, modelo, força e pedido) | no PR da G |
| Tarefas, boletins e registro salvos em disco ou só na RAM | depois do teste logado (onda 5) |

## Referência
llm-god (github.com/czhou578/llm-god): estudar como ele monta os painéis e escreve nas páginas. Não copiar código, porque a licença não está clara. O núcleo dele é outro: manda a mesma pergunta pra todas. O layout lado a lado dele também não é o nosso.

Não chuta. Se não souber como algo funciona, estuda o llm-god e, se precisar, usa a REA (Reverse Engineer Anything, pacote npm `rea-agents`) nele.
- Se a REA não estiver disponível nesta sessão, me avisa em vez de improvisar.
- Antes de rodar o llm-god (inclusive pela REA), me pergunta: a análise em tempo de execução não é isolada e roda o alvo com as minhas permissões.

## Como trabalhar comigo
- Sou estudante de ADS e venho de Java. No fim de cada etapa, explica em poucas linhas o que fez e por quê, porque preciso saber explicar em entrevista.
- Antes de mudar qualquer coisa da arquitetura acima, pergunta.
- Comando de terminal: explica cada parte antes.
- Você não está logado nas minhas contas. O que depende das páginas reais eu testo, então me diz exatamente o que testar e o que olhar.
- Uma etapa por vez, com commits pequenos.
