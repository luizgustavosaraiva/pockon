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
| `pockon.plugin({ start, ask, speakers, told, pair })` | O que o serviço chama. `start(kept)` quando ele começa; `ask(data, gadget)` quando o plugin no gadget chama `ask`, e o que ele devolve é a resposta (no máximo 4096 bytes, em 15 segundos). `gadget` tem o `id` dele: conte aos outros da pessoa o que foi decidido nele. `speakers()` para [quem fala](connecting-a-platform.pt-BR.md#quem-fala) |
| `pockon.http(path, { method, json, form, headers })` | Um pedido à plataforma, com o corpo em JSON ou como formulário. `headers` pode ter `authorization`, `dpop` e qualquer `x-`: para o login que [um pareamento](#um-pareamento) deu, e aí um 401 é só uma resposta. Dá `{ status, body }`, o corpo como texto. 16 ao mesmo tempo. `path` pode ser um endereço inteiro que [o pacote declara](#um-pareamento), e esse nunca recebe o login |
| `pockon.stream(path, on)` | Server-sent events: `on(name, data)` para cada um, e `on("closed")` no fim. Não volta sozinho. 4 ao mesmo tempo |
| `pockon.socket(path, { headers, on })` | Um WebSocket: `on("open")`, `on("message", data)`, com texto ou um `Uint8Array`, e `on("closed", why, code)` uma vez. Dá `send(data)` e `close()`. `headers` pode ter `authorization` e qualquer `x-`. Não volta sozinho. 4 ao mesmo tempo |
| `pockon.crypto` | Para uma plataforma que cifra de ponta a ponta: `random(n)`, `secret()` e `public(secret)` para chaves X25519, `shared(secret, theirs)`, `signer()`, `verifier(key)` e `sign(key, data)` para ES256 com chaves P-256 (32 bytes; a metade pública é x e y), `sha256(b)`, `hkdf(key, salt, info, n)` com SHA-256, `seal(key, iv, data, aad)` e `open(...)` para AES-256-GCM com a etiqueta no fim (`open` dá null quando algo foi mudado), `gunzip(b)` |
| `pockon.bytes(text)`, `text(bytes)`, `base64(bytes)`, `unbase64(text)` | Entre texto e bytes |
| `pockon.send(data, { gadget, key, ttl })` | Uma mensagem para o plugin, de até 4096 bytes, com as regras de [um evento](connecting-a-platform.pt-BR.md#eventos). Elas chegam na ordem em que foram enviadas |
| `pockon.gadgets()` | Os gadgets da pessoa com o plugin ligado: `[{ id, name, language }]` |
| `pockon.tell(data)` | Até 16 KB para o `told(data)` das outras conexões da pessoa com este plugin, no mesmo servidor: gadgets com uma conexão cada. Assim o que foi pedido num não é contado no outro |
| `pockon.keep(state)` | Até 16 KB que `start` recebe de volta quando o serviço reinicia |
| `pockon.wait(ms)`, `pockon.offset(zone, at)`, `pockon.log(text)` | Uma espera; quantos minutos um fuso está à frente do UTC; uma linha no log do serviço |

## A caixa

- Ele roda no QuickJS dentro de WebAssembly, numa thread à parte. Não alcança arquivo, segredo, outro plugin nem rede: só as
  chamadas acima, que o serviço faz por ele.
- Os pedidos vão só para o servidor que a pessoa conectou e para os endereços que o pacote declara. Um redirecionamento é recusado.
- **O login nunca entra.** O serviço o acrescenta em cada pedido. A única exceção é o que [um pareamento](#um-pareamento) deu.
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

## Um pareamento

Para uma plataforma que cifra de ponta a ponta, em que o código carrega chaves: só o tradutor consegue fazer a conexão. No lugar de `code`:

```json
"connect": { "server": "https://relay.example.com", "pair": { "hosts": ["https://*.relay.example.com"] } }
```

`hosts` são os outros endereços da plataforma, no máximo 4; `*.` vale por qualquer nome abaixo de um. O serviço chama
`pair(code, name, server)` com o que a pessoa colou, até 4096 letras, e ele tem 45 segundos. O que ele devolve, até 8 KB, fica guardado
cifrado, vai para `start(kept, secret)` e para mais nenhum lugar. Com `own_server`, `pockon.server(address)` dentro de `pair` diz
qual servidor o código indicou; `server` é o que a pessoa escreveu, ou o do pacote. O que `pair` lança vai para o log. Para a
pessoa ler o motivo, o erro leva `say`, por idioma, até 300 letras; com `needs: "address"` o painel também abre o campo do endereço:

```js
throw Object.assign(new Error("no address"), { say: { en: "Write the address too.", "pt-BR": "Escreva também o endereço." }, needs: "address" });
```

Quando a plataforma não aceita mais, `pockon.over()` encerra a conexão e a pessoa é chamada a conectar de novo.

## O que o serviço precisa alcançar

O endereço precisa responder ao serviço. O de `pockon.cubo.company` não alcança uma plataforma que está só no computador da
pessoa; um serviço da própria pessoa, na mesma rede, alcança.
