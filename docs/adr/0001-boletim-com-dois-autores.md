# 0001. O boletim da tarefa tem dois autores: a janela e a IA

- **Status:** Aceito
- **Data:** 16/12/2026

## Contexto

Na v2, um coordenador (qualquer uma das IAs) precisa saber como está cada tarefa sem abrir o chat dela. Ler as
conversas cruas não escala: as trocas crescem sem parar, cada anexo come o limite do plano, e conversa longa na
web estoura a janela de contexto (o modelo esquece o começo). A memória única da v1 já mostra isso.

Cada tarefa precisa de um resumo curto, o boletim (nome decidido no ADR 0005). Mas quem escreve? Há duas fontes, com confiança diferente:

- **A janela** observa fatos pelo adaptador: qual IA, qual modelo, o endereço da conversa, se está gerando,
  quantas trocas houve, quando mudou. É código nosso: confiável.
- **A IA da tarefa** é a única que entende o conteúdo (o que foi feito, o que falta). Mas o texto dela pode vir
  errado, longo demais ou envenenado (um site ou arquivo que ela leu pode ter injetado instruções).

## Decisão

O boletim tem duas partes que nunca se misturam:

1. **A janela viu**: os fatos que a janela observa. Escrita só pela janela.
2. **A IA escreveu**: campos fixos que a IA da própria tarefa preenche quando a janela pede, entre marcas geradas
   pela janela, com tamanho máximo. É dado, não ordem.

Na tela, as duas partes aparecem separadas. Pro coordenador, a parte da IA vai entre delimitadores e com o aviso
de que é dado (o mesmo jeito do `textos.ts`). O histórico de boletins só acrescenta: boletim novo não apaga o antigo.
Cada boletim guarda em qual troca foi feito, pra janela dizer quando ele está desatualizado.

Os campos exatos de cada parte ainda não foram decididos (ver CLAUDE.md, "Em aberto"). Os da parte da IA foram decididos
no ADR 0006.

## Alternativas

- **Só a janela escreve** (título, estado, última resposta): custo zero de plano, mas informação pobre. A janela
  não entende o que a tarefa produziu.
- **Só a IA escreve**, em toda resposta: estado sempre fresco, mas suja todas as respostas do chat, gasta plano e
  põe fatos (estado, modelo) na mão de quem pode errar ou mentir.
- **O coordenador lê a última resposta e monta o próprio resumo**: enche o contexto do coordenador rápido, que é o
  problema que o boletim existe pra resolver.

## Consequências

- O coordenador decide com poucos tokens: dez boletins curtos em vez de dez conversas.
- Pedir o boletim custa uma mensagem do plano da IA da tarefa, e suja o chat uma vez (a janela esconde o bloco).
- O que é fato nunca depende da IA: se ela escrever "terminei" e a janela vir que está gerando, vale a janela.
- Campo fixo e tamanho máximo limitam o estrago de texto envenenado (busca: *memory poisoning*, OWASP ASI06).
- Mais código: extrair e validar a parte da IA (thread E) e mostrar as duas partes separadas (threads H e F).
