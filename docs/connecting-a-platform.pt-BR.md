# Conectar uma plataforma

[English](connecting-a-platform.md) · **Português**

Como uma plataforma (um chat, um ERP, um sistema de monitoramento) fala com o plugin dela no gadget. Para quem escreve o
plugin e o lado da plataforma. A ideia por trás está em [O modelo de plugins](plugin-model.pt-BR.md#mensagens-quem-traduz).

A plataforma precisa de duas coisas, as duas padrões abertos com bibliotecas em toda linguagem:

1. **Um login que dá acesso a um aplicativo:** [OAuth 2.1](https://oauth.net/2.1/) com PKCE, um documento de descoberta
   ([RFC 8414](https://www.rfc-editor.org/rfc/rfc8414)) e clientes que se registram sozinhos
   ([RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)). O mesmo que um servidor MCP com login tem.
2. **Um endereço** que recebe três pedidos, e manda eventos assinados como [Standard Webhooks](https://www.standardwebhooks.com).

Nada da plataforma entra no serviço do Pockon: ele passa os bytes adiante e nunca os interpreta.

## No manifesto do plugin

```json
{
  "permissions": ["messages:send", "messages:receive"],
  "connect": {
    "server": "https://chat.example.com",
    "path": "/api/pockon",
    "scopes": ["pockon"],
    "own_server": true
  }
}
```

| Campo | O que é |
|---|---|
| `server` | O endereço da plataforma, sem nada depois. `http` simples só para uma na rede da própria pessoa |
| `path` | Onde, nesse servidor, ela recebe os pedidos do Pockon |
| `scopes` | O que o login pede. Inclua `offline_access` quando a plataforma precisar dele para dar um refresh token |
| `own_server` | A pessoa pode escolher um servidor dela, nas configurações do plugin |
| `hosted` | Onde a plataforma guarda um servidor para cada pessoa, como `https://{name}.example.com`. A pessoa escreve só o nome dela e o painel abre. Vai junto com `own_server` |

## O que a pessoa faz

No painel, em **Plugins**, o plugin mostra **Conectar**. A página da própria plataforma abre, a pessoa entra e permite, e
volta. **Desconectar** encerra. Uma conexão serve a todos os gadgets da pessoa.

**As configurações** (a engrenagem ao lado do plugin) têm o servidor e a conta. Com `own_server`, a pessoa digita ali o
endereço do dela, antes ou depois de conectar, e ele continua valendo nas versões novas do plugin; **Usar o padrão** volta ao
`server` do pacote. Trocar não quebra o que funciona: o plugin segue com o servidor em que está conectado até a pessoa conectar
no novo, e o painel avisa.

## O endereço da plataforma

Todo pedido traz `Authorization: Bearer <token>`, que diz quem é a pessoa.

| Pedido | Quando | Corpo |
|---|---|---|
| `PUT <path>` | conectou, ou conectou de novo | `{"plugin", "events": {"url", "secret"}}`; `events` é `null` num plugin sem `messages:receive` |
| `POST <path>` | o plugin chamou o `ask` | `{"gadget": {"id", "name", "language"}, "data"}` |
| `DELETE <path>` | a pessoa desconectou | nenhum |
| `GET <path>` | a pessoa abriu as configurações do plugin | nenhum; veja [Quem fala](#quem-fala) |

- **PUT:** guarde `url` e `secret`, no lugar dos anteriores, e responda qualquer 2xx. Com outra resposta a conexão não é
  feita, e a anterior continua.
- **POST:** `data` é o que o plugin mandou (até 2048 bytes), como JSON quando é JSON e como texto quando não é. O corpo de uma
  resposta 2xx vai para o plugin como está, até 4096 bytes. O prazo é de 15 segundos.
- **DELETE:** esqueça o endereço. O token também é revogado, quando o login tem onde.
- **401** quer dizer que o token acabou: o Pockon renova uma vez e tenta de novo. Quando não consegue, o plugin e o painel pedem
  que a pessoa conecte de novo.

## Quem fala

Opcional, para uma plataforma em que mais de um fala, como vários agentes. Responda o `GET` com quem são, até 64:

```json
{ "speakers": [{ "id": "bia", "name": "Bia" }, { "id": "lodi", "name": "Lodi" }] }
```

As configurações do plugin passam a ter **Vozes**: a pessoa escolhe uma para cada, entre as da conta que fala, e pode ouvir
ali mesmo. O plugin fala com `say_as(texto, "bia")`. Um `id` tem até 40 de `a-z A-Z 0-9 _ -`. Quem não tem voz escolhida usa
a de costume. A escolha é do provedor da voz: com outro, fala a de costume até a pessoa escolher de novo. Qualquer outra
resposta, ou um 404, quer dizer que não há quem separar.

## Eventos

Para mandar algo, faça um `POST` na `url` recebida, assinado com o `secret`. Com a biblioteca:

```ts
import { Webhook } from "standardwebhooks";

const id = `msg_${crypto.randomUUID()}`, at = new Date();
const body = JSON.stringify({ data: { title: "Pedido 4812 pago" } });
await fetch(url, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "webhook-id": id,
    "webhook-timestamp": String(Math.floor(at.getTime() / 1000)),
    "webhook-signature": new Webhook(secret).sign(id, at, body),
  },
  body,
});
```

| Campo | O que é |
|---|---|
| `data` | O que o plugin recebe, em `PK_EV_MESSAGE`: qualquer JSON, ou um texto. Até 4096 bytes |
| `gadget` | Só este gadget. Sem ele, todos os da pessoa que têm o plugin ligado |
| `key` | Um evento que ainda espera, com a mesma chave, é trocado por este: para um estado, em que só o último vale |
| `ttl` | Segundos que vale a pena guardar para um gadget desligado: 3600 sem ele, até 86400 |

| Resposta | O que quer dizer |
|---|---|
| `202 {"gadgets": 2}` | Guardado para esses tantos gadgets. 0: nenhum tem o plugin ligado agora |
| `400`, `413` | O corpo está errado ou grande demais, com o motivo |
| `401` | A assinatura ou a hora não confere |
| `410` | Esta conexão acabou: pare de mandar |
| `429` | Mais de 120 em um minuto: espere o que o `Retry-After` diz |

Um evento mandado de novo com o mesmo `webhook-id` não é entregue duas vezes. Um gadget recebe um evento por vez, em ordem, e até
32 esperam por ele: passando disso, o mais antigo sai. Um gadget ligado e conectado recebe em cerca de um segundo, também com o
plugin fechado ([o plugin acorda para isso](core-api.pt-BR.md#a-forma-de-um-plugin)).

## No plugin

O `ask` manda, o `PK_EV_ANSWER` traz a resposta e o `PK_EV_MESSAGE` um evento: veja [Core API](core-api.pt-BR.md#falar-com-o-serviço).
Quando não está conectado, ou a plataforma não responde, o motivo vem pronto para mostrar, no idioma da pessoa.

Um exemplo inteiro e pequeno: [o plugin de teste](../gadget/tests/talker), e [um substituto de plataforma](../service/server/test/fake-platform.ts)
com o login dele.

## O que fica guardado

O serviço guarda os tokens da pessoa e o segredo dos eventos, cifrados, e cada evento até o gadget o pegar ou o prazo dele
acabar. O que passa não vai para o log.
