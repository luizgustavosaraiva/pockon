# API: avisos e aprovações

[English](api.md) · **Português**

Qualquer sistema pode mandar um aviso ao Pockon de uma pessoa ou pedir que ela aprove algo, e receber a resposta: um
agente (Claude Code, Codex), um script, um ERP ("um cliente novo fechou", "chegou uma nota de entrada no depósito"). O
aviso abre no gadget na hora, aceso e com som, mesmo com a tela apagada e o chip cochilando. Para agentes que falam
MCP, e para as permissões do Claude Code, veja [MCP](mcp.pt-BR.md).

## Uma chave

No painel, **API › Nova chave**. O nome da chave aparece acima de cada aviso no gadget ("Claude Code",
"ERP"), então crie uma por sistema. Ela aparece uma vez só; o painel guarda só o começo dela e quando foi usada pela
última vez. Apagar a chave faz o que a usa parar na hora. Uma chave pode ser criada sem aprovações, para um
sistema que só informa. Cada chave manda até 20 mensagens por minuto e tem até 5 aprovações esperando.

Toda chamada envia a chave: `Authorization: Bearer pk_…`.

## Chamadas

Endereço base: o seu serviço, por exemplo `https://pockon.cubo.company/api/v1`.

| Chamada | Corpo | Resposta |
|---|---|---|
| `GET /gadgets` | | `{gadgets: [{id, name, online, language}]}` |
| `POST /notify` | `{title, text?, urgent?, from?, gadget?}` | `201 {id, gadgets}` |
| `POST /ask` | `{title, text?, options?, timeoutSec?, from?, gadget?, wait?}` | o resultado, abaixo |
| `POST /question` | `{question, options?, many?, say?, part?, timeoutSec?, from?, gadget?, wait?}` | o resultado, abaixo |
| `GET /ask/:id?wait=<s>` | | o resultado, esperando até `wait` segundos (no máximo 240) |
| `DELETE /ask/:id` | | `{id, cancelled}`: a aprovação sai dos gadgets |

- `title` até 60 caracteres; `text` até 280 (rola no gadget); `from` até 24, no lugar do nome da chave.
- `gadget`: o id ou o nome de um gadget. Sem ele, todos os gadgets da conta recebem; numa aprovação vale a primeira
  resposta em qualquer um deles, e as outras fecham.
- `urgent`: o aviso toca três vezes.
- `options`: um ou dois botões, até 12 caracteres cada; `["Negar", "Aprovar"]` por padrão. A resposta traz o texto
  da opção e o índice dela.
- `timeoutSec`: de 10 a 600, 120 por padrão. Sem resposta até lá, a aprovação sai do gadget.
- `wait`: `false` responde na hora com `pending`; por padrão a chamada espera a resposta (até 240 s; depois disso
  responde `pending` e `GET /ask/:id?wait=…` continua esperando).

Resultado de uma aprovação:

```json
{ "id": "…", "status": "answered", "choice": "Aprovar", "index": 1, "gadget": { "id": "…", "name": "Mesa" } }
```

`status` é `answered`, `timeout`, `cancelled` ou `pending`.

Uma pergunta (`POST /question`) tem `question` de até 280 caracteres e até 8 `options`, cada uma `{label, note?}` com até 60 e 90.
`many` deixa marcar várias, `say: false` tira a resposta falada, e `part` ("2 de 3") diz qual de várias ela é: a próxima de
uma série aparece na hora, em silêncio. `GET` e `DELETE /ask/:id` servem para ela também. `409` com `OLD_GADGET` quando
nenhum gadget tem o firmware 0.3.26. Uma resposta não é uma aprovação:

```json
{ "id": "…", "status": "answered", "picks": [0], "choices": ["Postgres"], "said": null, "gadget": { "id": "…", "name": "Mesa" } }
```

O texto aparece como foi enviado, no idioma do gadget (`GET /gadgets` informa). Caracteres que as fontes do gadget
não têm são trazidos para elas: aspas e travessões tipográficos viram os simples, `€` vira `EUR`, `²` vira `2`,
outros acentos saem (`ñ` → `n`), emojis são removidos.
Sete letras, minúsculas e maiúsculas, vieram com o francês: `è ë î ï ù û œ`. Elas ficam num gadget em francês e viram simples nos outros (`è` → `e`, `œ` → `oe`); as demais, como `é`, `à` e `ç`, aparecem em todos. O gadget
guarda 511 bytes de `text`, e uma letra com acento ocupa dois: o que não cabe termina em `…`.

Erros vêm com uma frase dizendo o que corrigir: `401` sem chave válida, `400` com o campo errado, `404` para um
gadget que não está na conta, `403` para uma chave que não pode fazer isso, `429` acima dos limites, `409` quando a conta não tem gadget.

## Exemplos

```sh
curl -X POST https://pockon.cubo.company/api/v1/notify \
  -H "Authorization: Bearer $POCKON_KEY" -H "Content-Type: application/json" \
  -d '{"title": "Nota de entrada", "text": "Chegou a NF 4812 da Distribuidora Sul no depósito."}'

curl -X POST https://pockon.cubo.company/api/v1/ask \
  -H "Authorization: Bearer $POCKON_KEY" -H "Content-Type: application/json" \
  -d '{"title": "Liberar o pedido 4812?", "options": ["Recusar", "Liberar"], "timeoutSec": 300}'
```

## No gadget

As telas 10 (aviso) e 11 (aprovação) do design system. Um aviso fecha com OK, o X, o botão de voltar ou deslizando, e
o serviço fica sabendo que foi visto. Uma aprovação fica até alguém tocar numa opção ou ela terminar em outro lugar
(respondida em outro gadget, tempo esgotado, cancelada), e mantém a tela acesa enquanto isso. Com várias abertas, elas
vêm uma depois da outra, da mais antiga para a mais nova. Com uma aprovação aberta o gadget pergunta ao serviço a cada
2 segundos, para o toque chegar a quem pediu nesse tempo; fora isso o pedido do gadget espera no serviço e um aviso
novo chega na hora.
