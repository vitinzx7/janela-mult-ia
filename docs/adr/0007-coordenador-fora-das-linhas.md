# 0007. O coordenador fica fora das linhas e pede tarefa por bloco

- **Status:** Aceito (escolhido pelo Vitin em 17/12/2026; o formato do bloco vem no PR da G pra ele aprovar)
- **Data:** 17/12/2026

## Contexto

A v1 tem linhas, grupos e um crachá por grupo: só troca mensagem quem está ligado, e o mestre do grupo delega
pros chats que encostam nele. A v2 trouxe o coordenador, que sabe de todas as tarefas, e os chats de tarefa,
que cada um tem a sua conversa. Faltava decidir como os dois convivem com o que a v1 já faz, e como o
coordenador pede uma tarefa nova.

Se o coordenador entrasse num grupo, a memória única e o delegar da v1 passariam a mandar texto pra ele (e dele
pros chats do grupo), e ele leria conversa crua, que é o que o boletim existe pra evitar. Se um chat de tarefa
entrasse num grupo, a conversa da tarefa se misturaria com a do grupo e o boletim deixaria de descrever só a
tarefa.

## Decisão

1. O coordenador e os chats de tarefa ficam **fora das linhas e dos grupos**. A janela recusa ligar uma linha
   neles, e o chat que vai receber o crachá também fica de fora enquanto a troca acontece.
2. O coordenador tem **crachá próprio, um por janela**, separado do crachá de grupo da v1. Só recebe o crachá um
   chat aberto, sem linha e que não é de tarefa.
3. O coordenador **pede tarefa nova com um bloco** entre marcas geradas pela janela, como o boletim:

   ```
   [[TAREFA K7Q2]]
   ia: claude, chatgpt ou gemini
   modelo: o nome que o site mostra (opcional)
   força: (opcional)
   pedido: o que a tarefa precisa entregar
   [[FIM K7Q2]]
   ```

   O código vale enquanto aquele chat estiver com o crachá. A janela só lê blocos da última resposta do
   coordenador, com o código dele, e cada bloco vira um item na Aprovação. Só depois do OK a tarefa é criada.

## Alternativas

- **Coordenador como mestre de um grupo da v1**: reaproveita o delegar, mas o grupo inteiro passa a ver o que
  ele escreve e ele passa a receber conversa crua. Mistura os dois modelos.
- **Coordenador sem pedir tarefa**: ele só sugere em texto e o Vitin cria na mão. Mais simples, mas o Vitin
  vira copiador de texto entre a resposta e o formulário.
- **Pedido de tarefa sem marca** (a janela procura "crie uma tarefa..." no texto): qualquer resposta que cite o
  formato viraria pedido. A marca única por crachá limita o que conta.

## Consequências

- A v1 continua igual: linhas, grupos, memória única e crachá de grupo não sabem do coordenador.
- O coordenador recebe só o pacote (objetivo, boletins, registro, boletim do anterior), anexado na caixa sem
  enviar, e cada pacote passa pela Aprovação.
- Bloco de tarefa repetido na mesma resposta (ou lido de novo na próxima passada) não vira dois pedidos: a janela
  lembra quais blocos já viu enquanto o crachá não muda de mão.
- O bloco é texto de IA: pode vir com IA que não existe, pedido vazio ou pedido gigante. A janela recusa os
  três (e avisa), e o que passa ainda espera o OK na Aprovação.
- Busca: *prompt injection*, OWASP LLM01; *excessive agency*, OWASP LLM06.
