# 0003. A v2 é construída dentro da janela-multi-ia, em branches

- **Status:** Aceito
- **Data:** 16/12/2026

## Contexto

A v2 (coordenador e tarefas) precisa de quase tudo que a v1 já tem e testou logado nos 3 sites em 09/11:
adaptadores (escrever, enviar, ler, anexar sem enviar, saber se está gerando, endereço da conversa), marcas,
fila de Aprovação e o núcleo testável com adaptadores falsos.

Na conversa de 16/12 apareceram três caminhos: continuar na janela, tirar os adaptadores pra uma biblioteca e
fazer um app novo em cima, ou começar do zero.

## Decisão

Continuar no mesmo repositório. A v1 fecha na `main` com uma tag (sugestão: `v1.0.0`). A v2 entra por branches
`v2/<letra>-<nome>`, uma por thread, cada uma com um PR pra `main`. "Tarefa" e "boletim" entram no núcleo, ao lado
do que já existe.

A `main` continua sendo o que roda no dia a dia (o atalho do menu compila o que está na pasta), então cada PR da
v2 entra sem quebrar a v1.

## Alternativas

- **Biblioteca de adaptadores + app novo**: separa bem as coisas, mas é trabalho antes de qualquer funcionalidade
  e duplica a interface. Fica como saída se a mesa e as tarefas brigarem no núcleo.
- **Do zero**: joga fora o que foi medido logado (seletores, anexo, leitura da conversa).
- **Uma branch `v2` longa, que só entra na `main` no fim**: protege a v1, mas acumula conflito e adia o uso
  real. Não foi a escolhida; se o Vitin preferir, este ADR é substituído.

## Consequências

- A v2 começa usando o que já funciona, e cada onda é testável com os falsos que já existem.
- Risco: a mesa (linhas, grupos, crachá de grupo) e a lista de tarefas podem brigar no núcleo. Se virar gambiarra,
  a saída é a biblioteca de adaptadores.
- A tag da v1 marca o ponto de volta, caso a v2 dê errado.
- Como a v2 entra aos poucos na `main`, toda thread precisa deixar o app rodando ao fim do PR.
