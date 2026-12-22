# agentes.chat

[English](agentes-chat.md) · **Português**

> **Provisório.** Esta primeira ligação fica dentro do serviço, o que o [modelo de plugins](plugin-model.pt-BR.md) não
> permite. Ela dá lugar ao plugin do agentes.chat: veja [Onde estamos](status.pt-BR.md).

Segure a tela do gadget, fale, e um agente seu no [agentes.chat](https://agentes.chat) responde, por escrito e falando.
Se ele precisar da sua aprovação para alguma coisa, a pergunta chega ao gadget.

## Configurar

1. No painel, configure antes a **Voz**: o serviço ouve e fala com as suas chaves ([Voz](voice.pt-BR.md)). Com um agente
   conectado, o modelo de texto não é usado.
2. Em **agentes.chat**, aperte **Conectar** e informe o endereço do seu servidor. O seu agentes.chat abre e pergunta o
   que dar ao Pockon. Para aprovar pelo gadget, escolha o acesso mais amplo; com menos, o gadget diz para decidir no
   agentes.chat.
3. Escolha quem responde: o assistente do próprio Pockon ou um dos seus agentes.

Instalar o plugin no gadget ([por USB](plugins.pt-BR.md#instalar), `plugins/agentes-chat`) traz o app **Agentes**, que
mostra quem responde e troca ali mesmo. Falar com o agente funciona sem ele.

**Desconectar**, no painel, encerra o acesso no agentes.chat também.

## O que esperar

- O que você fala chega ao agente como se você tivesse escrito na sua conversa direta com ele, e fica lá.
- A resposta do agente é esperada na tela por até um minuto. Depois disso o gadget diz que ele continua trabalhando, e a
  resposta chega como **aviso** no mesmo gadget, por até um dia.
- Uma **aprovação** abre no gadget que começou a conversa, e só nele. O que se aprova em outro lugar do agentes.chat não
  toca o seu gadget: ele é um lugar para conversar, não um espelho.
- Uma aprovação que não cabe inteira na tela não é oferecida ali: o gadget diz para ler no agentes.chat. Ninguém aprova
  o que não pôde ler.
- Uma pergunta do agente chega como aviso. Segure para falar e responda.
- Sair da tela não desfaz o que já foi enviado.

## Como funciona

O Pockon entra como um app da pessoa, pelo servidor MCP que o agentes.chat já tem: nada é instalado nem mudado lá.

| Etapa | Como |
|---|---|
| Login | OAuth 2.1 com PKCE e registro dinâmico. Os tokens ficam no banco do Pockon, cifrados com uma chave feita do `BETTER_AUTH_SECRET` |
| Falar | `send_to_agent`, depois `wait_for_reply` até a tarefa acabar |
| Aprovar | `read_approvals` para o que se pede, `approvals` para a escolha feita no gadget |
| Quem responde | `list_agents` |

O código está em [`service/server/src/clients`](../service/server/src/clients). O Pockon acompanha uma tarefa até ela
acabar, também depois que o serviço reinicia.

O app no gadget é um [plugin](plugins.pt-BR.md) num [arquivo C](../plugins/agentes-chat/main.c) só, de 6,8 KB. Ele não
guarda chave: [pergunta](core-api.pt-BR.md#falar-com-o-serviço) à outra metade dele, no serviço.

## Experimentar sem o agentes.chat

O [`test/fake-agentes.ts`](../service/server/test/fake-agentes.ts) fica no lugar dele: login, agentes, respostas e
aprovações. Os testes do serviço e o `sim/test.ts` usam esse dublê, e os testes nas placas reais também usaram. Ele foi
escrito a partir do código do agentes.chat; o primeiro login num de verdade ainda está por fazer.
