# 0004. PR da v2 entra na `main` com squash

- **Status:** Aceito
- **Data:** 16/12/2026

## Contexto

Na v1, cada etapa entrou na `main` com um merge commit (`merge: janela/...`), que leva junto todos os commits
pequenos da branch. Na v2, várias threads trabalham ao mesmo tempo, cada uma com vários commits pequenos (um por
mudança lógica). O Vitin quer uma `main` que se leia como a lista do que o projeto ganhou, e quer escrever ele
mesmo a mensagem final de cada entrega.

## Decisão

Todo PR da v2 entra com **squash merge**, feito pelo Vitin, com a mensagem final escrita por ele (Conventional
Commits, em português). Os commits pequenos continuam visíveis no PR, no GitHub.

## Alternativas

- **Merge commit** (o jeito da v1): guarda tudo, mas a `main` fica com dezenas de commits por onda.
- **Rebase merge**: história reta, mas todos os commits pequenos entram na `main` do mesmo jeito.

## Consequências

- Um commit por thread na `main`: fácil de ler e de desfazer uma thread inteira (`git revert <commit>`).
- Perde a granularidade dentro da `main`: o `git bisect` acha a thread, não o commit pequeno. O detalhe fica no PR.
- Depois do squash, a branch da thread não serve pra continuar: trabalho novo começa de uma branch nova a partir
  da `main`.
- Opcional, decisão do Vitin: deixar só o squash ligado no repositório (Settings › General › Pull Requests).
