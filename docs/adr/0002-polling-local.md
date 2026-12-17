# 0002. O estado da tarefa é visto de fora, por polling local

- **Status:** Aceito
- **Data:** 16/12/2026

## Contexto

Cada tarefa tem um estado (na fila, rodando, aguardando, travou, pronta). Os sites das IAs não avisam ninguém
quando terminam de responder: não existe evento nem webhook pros chats web, e a v1 não usa API. A IA também não é
uma fonte boa: pedir pra ela informar o estado suja o chat, gasta plano e pode vir errado.

A v1 já resolve um problema parecido perguntando de tempos em tempos: o fio lê a última resposta de cada mestre a
cada 2 s, e o `vigiarAteTerminar()` (`src/nucleo/vigia.ts`) decide o fim por `marca`, `parou-sem-marca` ou
`tempo-esgotado`.

## Decisão

O estado é visto **de fora**, por **polling local**: o processo principal pergunta ao adaptador de cada chat
carregado, a cada poucos segundos, se está gerando e qual é a última resposta. Reaproveita o
`vigiarAteTerminar()`. Chat fechado não é vigiado: a tarefa guarda o último estado visto.

"Travou" é quando a tarefa passa de um limite configurável sem soltar texto novo. Se houver seletor medido pro
"pensando" do modo de raciocínio de cada site, ele conta como gerando.

Nada sai da máquina: o polling fala só com as páginas já abertas.

## Alternativas

- **A IA informa o estado** (no fim de cada resposta): suja o chat e gasta plano, e o estado vira texto não
  confiável.
- **Observar o DOM por eventos** (`MutationObserver` dentro da página): responde na hora, mas precisa de código
  rodando no mundo da página e de um canal de volta pro processo principal, o que aumenta a superfície que a regra
  de segurança quer pequena (nada exposto pro mundo da página). Fica como otimização futura, se o polling pesar.
- **Servidor ou webhook**: não existe pros chats web, e quebraria a regra de rede só pros sites.

## Consequências

- O estado atrasa até um intervalo de polling. Pra tarefa de minutos, não importa.
- Custo de CPU pequeno e proporcional aos chats abertos. Como a máquina só aguenta poucos chats abertos (uns
  300 MB cada), são poucos.
- Testável sem site: o adaptador falso e o relógio falso de `test/falsos/` simulam o tempo.
- O limite do "travou" depende de medir logado quanto tempo o raciocínio de cada site fica sem soltar texto (teste
  do Vitin na thread D).
