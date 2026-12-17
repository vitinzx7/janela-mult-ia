# Janela Multi-IA

**Uma mesa só para Claude, ChatGPT e Gemini.**

A Janela Multi-IA é um aplicativo desktop pessoal para abrir e organizar os chats web de Claude, ChatGPT e Gemini no mesmo espaço. Você entra com suas contas diretamente nos sites; o app não usa as APIs dos provedores.

## O que dá para fazer

- Manter vários chats abertos e alternar entre eles numa só mesa.
- Comparar respostas ou levar uma conversa para outra IA.
- Conectar assistentes para delegar pedidos, sempre com sua aprovação antes dos envios automáticos.
- Acompanhar tarefas na aba **Tarefas** e usar um coordenador para organizar o trabalho.

## Estado do projeto

**Em fase alfa — [`v0.3.0-alpha.2`](https://github.com/vitinzx7/janela-mult-ia/tree/v0.3.0-alpha.2).** O projeto segue em desenvolvimento, e os recursos do coordenador e das tarefas ainda estão sendo validados.

## Começar

Com Node.js e npm instalados, rode na pasta do projeto:

```bash
npm install
npx install-electron
npm start
```

Na primeira abertura, faça login nos sites dentro da própria janela. As sessões ficam no perfil local do app, separado do perfil normal do navegador.

O desenvolvimento e os testes estão sendo feitos no Pop!_OS. Para ver o guia completo, o histórico de implementação e os detalhes de uso, consulte o [manual do projeto](docs/manual-e-historico.md).

## Sobre os serviços de terceiros

O aplicativo automatiza interações com as páginas de Claude, ChatGPT e Gemini. Os termos dos serviços podem mudar; confira as versões atuais antes de usar. O uso com suas contas fica sob sua responsabilidade.

- [Termos do ChatGPT](https://openai.com/policies/terms-of-use/)
- [Termos do Claude](https://www.anthropic.com/legal/consumer-terms)
- [Termos do Google](https://policies.google.com/terms)
