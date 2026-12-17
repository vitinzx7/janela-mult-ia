# Decisões de arquitetura (ADRs)

Cada arquivo aqui registra uma decisão que muda como o projeto é construído: o problema, o que foi decidido,
o que ficou de fora e o preço da escolha. Serve pra quem chega depois (uma thread nova, eu daqui a seis meses)
entender o porquê sem reler a conversa inteira.

- Um arquivo por decisão, numerado na ordem em que foi tomada: `NNNN-nome-curto.md`.
- Campos: **Status**, **Contexto**, **Decisão**, **Alternativas**, **Consequências**.
- Status: `Proposto` (falta o Vitin decidir), `Aceito` (vale a partir do merge do PR que traz o arquivo),
  `Substituído por NNNN` (outra decisão tomou o lugar).
- Decisão aceita não se reescreve: se mudar, entra um ADR novo que substitui o antigo, e o antigo ganha o
  status `Substituído por NNNN`.
- O contrato do dia a dia continua sendo o [CLAUDE.md](../../CLAUDE.md); o ADR guarda o porquê.

| Nº | Decisão | Status |
|---|---|---|
| [0001](0001-boletim-com-dois-autores.md) | O boletim da tarefa tem dois autores: a janela e a IA | Aceito |
| [0002](0002-polling-local.md) | O estado da tarefa é visto de fora, por polling local | Aceito |
| [0003](0003-v2-dentro-da-janela.md) | A v2 é construída dentro da janela-multi-ia, em branches | Aceito |
| [0004](0004-squash-merge.md) | PR da v2 entra na `main` com squash | Aceito |
| [0005](0005-nome-boletim.md) | O resumo da tarefa se chama boletim | Aceito |
| [0006](0006-campos-do-boletim.md) | A parte da IA no boletim: pedido, entregue, falta | Aceito |
| [0007](0007-coordenador-fora-das-linhas.md) | O coordenador fica fora das linhas e pede tarefa por bloco | Aceito |

Formato inspirado no de Michael Nygard. Busca: *architecture decision record*, *ADR Nygard*, adr.github.io.
