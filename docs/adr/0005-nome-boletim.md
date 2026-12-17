# 0005. O resumo da tarefa se chama boletim

- **Status:** Aceito
- **Data:** 16/12/2026

## Contexto

O desenho da v2 chamava de "ficha" o resumo de cada tarefa (ADR 0001) e o do coordenador. Mas "ficha" já existe no
projeto, com outro sentido:

- Na barra de cima, cada chat tem a sua ficha (o botão com a bolinha do semáforo): classe `.ficha` em
  `src/interface/estilos.css`, função `ficha()` em `src/interface/ui.ts`, seletor `.ficha` nos testes de
  `src/janela/main.ts` e várias menções no README ("volta pela ficha dele na barra de cima").
- Dentro de `src/nucleo/marcas.ts`, a interface interna `Ficha` (cada marca achada no texto).

Usar o mesmo nome pras duas coisas confundiria quem lê o código, os testes e o README.

## Decisão

O resumo se chama **boletim**: boletim da tarefa e boletim do coordenador. No código, `Boletim`. "Ficha" continua
sendo o botão de cada chat na barra.

## Alternativas

- **Ficha, renomeando a da barra**: mantinha o nome do desenho, mas mexia na interface e no README da v1, fora da v2.
- **Resumo**: o mais óbvio, mas sugere texto só da IA, e metade do boletim são fatos que a janela viu.
- **Súmula**: registro com campos fixos, como a súmula do jogo; menos comum no dia a dia.

## Consequências

- Nada da v1 muda de nome.
- A conversa de 16/12 e o plano de ondas, que ficam fora do repo, ainda dizem "ficha": lá, "ficha da tarefa",
  "ficha da IA" e "ficha do coordenador" querem dizer boletim.
- A interface `Ficha` interna de `marcas.ts` não aparece na tela; pode ficar, ou a thread que mexer em `marcas.ts`
  renomeia pra algo como `MarcaAchada`.
