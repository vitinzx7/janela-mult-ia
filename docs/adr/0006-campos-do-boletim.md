# 0006. Campos da parte da IA no boletim

- **Status:** Aceito
- **Data:** 17/12/2026

## Contexto

O ADR 0001 dividiu o boletim em duas partes (a janela viu, a IA escreveu) e deixou os campos em aberto. O
coordenador precisa decidir o próximo passo sem abrir o chat da tarefa.

O que a janela já vê sozinha (estado, modelo, número de trocas) não precisa estar na parte da IA. E o Vitin às
vezes manda instrução direto no chat da tarefa, sem passar pela janela: o pedido com que a tarefa foi criada pode
não ser mais o pedido de verdade.

## Decisão

A parte da IA tem três campos fixos:

1. **pedido**: o pedido atual, como a IA entendeu (inclui o que o Vitin mandou direto no chat).
2. **entregue**: o que ela entregou até agora.
3. **falta**: o que falta, ou "concluído".

## Alternativas

- **Mais campos** (decisões tomadas, riscos, próximos passos, arquivos citados): mais tokens no coordenador e mais
  espaço pra IA inventar. Se fizer falta, entra num ADR novo.
- **Sem o campo pedido**, confiando no pedido da criação: perde o que o Vitin mudou direto no chat.

## Consequências

- O coordenador sabe o que a tarefa virou, o que já existe e o que falta, com três campos curtos.
- "Concluído" é a opinião da IA: a tarefa só fica pronta quando o Vitin marca (CLAUDE.md, "Estados").
- O campo pedido também é onde uma instrução injetada apareceria (a IA passa a "entender" um pedido que o Vitin
  não fez). Se a parte da janela guardar o pedido da criação, o coordenador e o Vitin veem quando os dois divergem.
- O tamanho máximo de cada campo e os nomes no código ficam com as threads C e E.
