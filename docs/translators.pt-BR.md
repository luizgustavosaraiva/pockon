# Tradutores

[English](translators.md) · **Português**

Para uma plataforma que já tem uma entrada para aplicativos, e nada feito para o Pockon. O plugin dela traz um arquivo,
`translator.js`, que transforma o que a plataforma diz no que o plugin desenha, e o caminho de volta. Ele roda no serviço do
Pockon, isolado. A pessoa instala o plugin, informa o endereço da plataforma dela e conecta: não há mais nada para instalar,
e a plataforma não muda nada.

Uma plataforma que já fala as palavras do plugin não precisa de um: veja [Conectar uma plataforma](connecting-a-platform.pt-BR.md).

## Um exemplo

```js
pockon.plugin({
  start() {
    pockon.stream("/events", (name, data) => {
      if (name === "order") pockon.send({ title: JSON.parse(data).title });
    });
  },
  async ask({ order }) {
    const r = await pockon.http(`/orders/${order}`);
    return { state: JSON.parse(r.body).state };
  },
});
```

## O que ele tem

É JavaScript puro (sem módulos, sem Node, sem navegador), de até 128 KB, com `pockon` e mais nada:

| Chamada | O que faz |
|---|---|
| `pockon.plugin({ start, ask, speakers, told })` | O que o serviço chama. `start(kept)` quando ele começa; `ask(data, gadget)` quando o plugin no gadget chama `ask`, e o que ele devolve é a resposta (no máximo 4096 bytes, em 15 segundos). `gadget` tem o `id` dele: conte aos outros da pessoa o que foi decidido nele. `speakers()` para [quem fala](connecting-a-platform.pt-BR.md#quem-fala) |
| `pockon.http(path, { method, json })` | Um pedido à plataforma; dá `{ status, body }`, o corpo como texto. 16 ao mesmo tempo |
| `pockon.stream(path, on)` | Server-sent events: `on(name, data)` para cada um, e `on("closed")` no fim. Não volta sozinho. 4 ao mesmo tempo |
| `pockon.send(data, { gadget, key, ttl })` | Uma mensagem para o plugin, de até 4096 bytes, com as regras de [um evento](connecting-a-platform.pt-BR.md#eventos). Elas chegam na ordem em que foram enviadas |
| `pockon.gadgets()` | Os gadgets da pessoa com o plugin ligado: `[{ id, name, language }]` |
| `pockon.tell(data)` | Até 16 KB para o `told(data)` das outras conexões da pessoa com este plugin, no mesmo servidor: gadgets com uma conexão cada. Assim o que foi pedido num não é contado no outro |
| `pockon.keep(state)` | Até 16 KB que `start` recebe de volta quando o serviço reinicia |
| `pockon.wait(ms)`, `pockon.offset(zone, at)`, `pockon.log(text)` | Uma espera; quantos minutos um fuso está à frente do UTC; uma linha no log do serviço |

## A caixa

- Ele roda no QuickJS dentro de WebAssembly, numa thread à parte. Não alcança arquivo, segredo, outro plugin nem rede: só as
  chamadas acima, que o serviço faz por ele.
- Os pedidos vão só para o servidor que a pessoa conectou. Um redirecionamento é recusado.
- **O login nunca entra.** O serviço o acrescenta em cada pedido.
- 32 MB de memória e meio segundo por vez. Quem passa disso é fechado, e recomeça mais tarde a cada vez.
- Uma versão nova do plugin traz o tradutor dela. Um sem assinatura nunca toma o lugar de um assinado.

## O login

Com OAuth, como em [Conectar uma plataforma](connecting-a-platform.pt-BR.md); o `path` não é usado. Ou por um código que a
plataforma mostra e a pessoa digita, em `connect.code`:

```json
"connect": {
  "server": "http://192.168.1.10:7337",
  "own_server": true,
  "code": {
    "path": "/pair",
    "send": { "code": "{code}", "name": "{gadget}" },
    "key": "key",
    "header": "cookie",
    "value": "session={key}"
  }
}
```

O serviço manda `send` por `POST` para `path`, com o código no lugar de `{code}`, e guarda, cifrado, o campo `key` da resposta.
Ele vai em `header` (`authorization`, `cookie` ou `x-api-key`) como `value` diz. A pessoa pode digitar o código ou colar um
link com `?code=` nele. O texto `connect_help` das traduções diz onde a plataforma o mostra. No lugar de um valor, `{gadget}` dá o nome a mostrar lá: "Pockon", com o nome do gadget quando a conexão é de um só. A pessoa pode ligar cada gadget a uma conta própria: cada conexão roda um tradutor só dela, e `pockon.gadgets()` e `pockon.send` só veem os gadgets dela.

Um 401 encerra a conexão, e a pessoa é chamada a conectar de novo.

## O que o serviço precisa alcançar

O endereço precisa responder ao serviço. O de `pockon.cubo.company` não alcança uma plataforma que está só no computador da
pessoa; um serviço da própria pessoa, na mesma rede, alcança.
