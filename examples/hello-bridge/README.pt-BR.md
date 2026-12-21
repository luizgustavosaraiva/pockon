# hello-bridge

[English](README.md) · **Português**

A menor bridge útil, usada em [Criar um plugin](../../docs/creating-a-plugin.pt-BR.md):

- uma tela inicial com um título e uma dica, vindos de `translations/en.json` e `translations/pt-BR.json`;
- um toque manda `{"type":"hello.tap"}` para a metade do client no serviço;
- a resposta aparece com a capability `notice.show@1` do core, no idioma do gadget.

| Arquivo | O que é |
|---|---|
| `manifest.json` | id, versão, API do core, a capability que exige, idiomas (valida contra `schemas/manifest.schema.json`) |
| `bridge/bridge.c` | a bridge, escrita usando `gadget/include/pockon/plugin.h` |
| `translations/*.json` | o texto em inglês e português, com as mesmas chaves |

Copie esta pasta para começar o seu próprio plugin.
