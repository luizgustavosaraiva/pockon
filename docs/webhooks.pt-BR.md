# Webhooks: qualquer sistema que já manda alguma coisa

[English](webhooks.md) · **Português**

Muitos sistemas sabem mandar algo para um endereço quando alguma coisa acontece: uma loja, um monitor, um backup, um
formulário. Um webhook do Pockon é esse endereço. Ele recebe o que o sistema já manda, e a pessoa escolhe no painel o que
vai no [aviso](notices.pt-BR.md). Ninguém programa, e o Pockon não sabe nada do sistema que manda.

Para escrever a chamada você mesmo, ou para pedir uma aprovação, use a [API](api.pt-BR.md).

## Como criar

1. No painel, **API › Webhooks › Novo webhook**: o nome, que aparece acima de cada aviso, e os gadgets que ele alcança.
2. Cole o endereço no outro sistema, onde ele pede uma URL de webhook, e mande um teste por lá.
3. O que chegou aparece sozinho, campo por campo. Toque nos que vão no título e no texto, e escreva em volta deles.
4. Se for demais, ligue **Avisar só às vezes**: ele só avisa quando um campo tem um valor, como `error.level` é
   `critical`. Maiúsculas não fazem diferença.
5. **Testar no gadget** manda como está na tela; **Salvar** faz valer.

Até salvar, nada chega ao gadget: o que vem espera no painel, e a lista diz que falta montar o aviso.

## O que ele recebe

`POST` no endereço, sem chave: JSON, um formulário (também com JSON dentro de um campo) ou texto puro, que chega como o
campo `text`. O nome de um campo é o caminho dele: `{"error": {"title": "…"}, "tags": ["a"]}` dá `error.title` e `tags.0`.
Os nomes são os do sistema que manda; o Pockon mostra como vierem.

| Resposta | Quando |
|---|---|
| `201 {"status": "sent"}` | o aviso foi para os gadgets |
| `202 {"status": "skipped"}` | o campo não tinha o valor |
| `202 {"status": "kept"}` | o aviso ainda não foi montado |
| `400` | não veio nada dentro |
| `404` | não há webhook nesse endereço |
| `409` | nenhum gadget para avisar |
| `413` | mais de 256 KB |
| `429` | mais de 60 envios, ou 20 avisos, em um minuto |

O título vai até 60 letras e o texto até 280; o que passa é cortado com "…". Um campo que não veio deixa o lugar vazio, e
um título que ficou vazio vira o nome do webhook.

## Segurança

- **O segredo está no endereço.** Quem tem ele consegue mandar avisos, e mais nada: não lê nada da conta. Se vazar, apague
  o webhook e crie outro. Ele é guardado cifrado, e nunca aparece em **Registros**.
- **Só a última coisa que chegou fica guardada**, para a pessoa escolher os campos, até 300 letras de cada um.
- As assinaturas que alguns sistemas mandam junto não são conferidas.
- Cada envio fica em **Registros** por 30 dias, sem o que havia nele, também os que não avisaram.
