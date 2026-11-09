# Janela Multi-IA

Programa pessoal (não vou distribuir) que junta os chats web do Claude, do ChatGPT e do Gemini numa janela só, cada um com o meu login. Só assinatura, pelas páginas de chat de verdade. Nada de API.

Máquina: Pop!_OS (Linux), 5,5 GB de RAM.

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

Fora da v1: mesa redonda, arquivos automáticos e levar o contexto junto quando o crachá troca de mão no meio do projeto.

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
