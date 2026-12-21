# Criar um plugin

[English](creating-a-plugin.md) · **Português**

Este guia leva você do zero até um plugin rodando num gadget. Ele parte do princípio de que você nunca viu o Pockon.
Leia os [Conceitos](concepts.pt-BR.md) antes se alguma palavra daqui for nova; leva dez minutos.

Estado: o contrato (manifest, API, formato do pacote) está definido e foi testado numa placa de verdade. A ferramenta
de linha de comando `pockon` descrita aqui está sendo construída; até ela sair, os passos marcados com
**(ferramenta)** são feitos à mão com os scripts de `bench/`. Esta página vai sendo atualizada conforme cada passo
fica pronto.

## O que você vai construir

O exemplo em [`examples/hello-bridge`](../examples/hello-bridge) é uma bridge completa: uma tela inicial com texto em
inglês e português, e um toque que manda uma mensagem para a metade do client no serviço, que responde com um aviso.
Copie essa pasta para começar a sua.

## 1. Decida do que você precisa

| Você quer... | Você precisa de |
|---|---|
| Avisar, pedir aprovação, fazer uma pergunta ou mostrar uma tela a partir do seu agente | Nenhum plugin: use a [API e o MCP genéricos](integrating-a-client.pt-BR.md#client-genérico-api-e-mcp) |
| Dar ao gadget o visual, as telas e as funções da sua plataforma | Um plugin com uma **bridge**, mais uma metade do client no serviço |
| Acrescentar uma função para todas as plataformas (um sensor, uma pulseira, um tipo novo de tela) | Um plugin só com **extensions** |
| Suportar um hardware novo | Não é plugin: é uma placa, veja [Acrescentar uma placa](adding-a-board.pt-BR.md) |

## 2. Prepare a sua máquina

- **ESP-IDF v6.1.1**, para compilar código C para o ESP32-S3: siga o
  [guia de instalação](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html) da
  Espressif.
- **Rust (opcional)**, só se você escrever código de plugin em Rust: instale o compilador para Xtensa com o
  [espup](https://github.com/esp-rs/espup). Veja `bench/rust/` para os dois ajustes de compilação que este chip pede.
- **Python 3.10+**, para o script de empacotar.
- Uma placa suportada ([lista](../boards/README.pt-BR.md)) com o core do Pockon instalado, para testar num gadget de
  verdade.

## 3. Crie a pasta

```
meu-plugin/
├── manifest.json
├── bridge/            o código da sua bridge (C ou Rust)
├── extensions/        opcional, uma pasta por extension
├── assets/            opcional: imagens, animações, sons
└── translations/
    ├── en.json
    └── pt-BR.json
```

O `id` que você escolher (minúsculas, números e hífens, até 31 caracteres) dá nome ao pacote, à pasta no gadget e,
numa bridge, à metade do client no serviço.

## 4. Escreva o manifest

```json
{
  "$schema": "https://github.com/luizgustavosaraiva/pockon/blob/main/schemas/manifest.schema.json",
  "id": "hello-bridge",
  "name": "Hello",
  "version": "0.1.0",
  "chip": "esp32s3",
  "core_api": "0.2",
  "bridge": { "client": "hello", "code": "bridge" },
  "requires": ["notice.show@1"],
  "psram_budget_kb": 16,
  "languages": ["en", "pt-BR"],
  "license": "Apache-2.0"
}
```

- Liste em `requires` toda capability sem a qual você não funciona; o core recusa a instalação se faltar alguma. Liste
  em `optional` as que você usa quando existem. As capabilities do core estão na
  [API do core](core-api.pt-BR.md#capabilities).
- `languages` tem de ter todos os idiomas que o core suporta.
- O manifest tem de validar contra o [`schemas/manifest.schema.json`](../schemas/manifest.schema.json). Editores que
  entendem `$schema` (VS Code, JetBrains) conferem enquanto você digita.

## 5. Escreva as traduções

Todo texto que a pessoa lê vem daqui, com as mesmas chaves em cada arquivo:

```json
{ "home.title": "Hello", "home.hint": "Tap to say hello" }
```

```json
{ "home.title": "Olá", "home.hint": "Toque para dar oi" }
```

Regras (conferidas ao empacotar e de novo ao instalar): as mesmas chaves em todos os idiomas, os mesmos
`{campos}`, nenhum texto vazio. Veja [Idiomas](languages.pt-BR.md).

## 6. Escreva a bridge

Inclua um cabeçalho, o [`pockon/plugin.h`](../gadget/include/pockon/plugin.h), e exporte um `pockon_bridge`:

```c
#include "pockon/plugin.h"

static const pk_api_t *api;

static bool init(const pk_api_t *core) {
  api = core;
  return true;
}

static void on_event(const pk_event_t *ev) {
  if (ev->kind == PK_EV_START) api->request_draw();
  if (ev->kind == PK_EV_DRAW) {
    api->fill(0x0000);
    api->draw_text(PK_FONT_TITLE, 120, 100, api->text("home.title"), 0xFFFF, PK_ALIGN_CENTER);
  }
}

const pk_bridge_t pockon_bridge = {
  .magic = PK_BRIDGE_MAGIC, .api_major = PK_API_MAJOR, .api_minor = 2, .init = init, .on_event = on_event,
};
```

O que ter em mente (a lista completa está na [API do core](core-api.pt-BR.md#regras-do-código-de-plugin)):

- O seu código só roda dentro de `on_event` e tem de voltar em até 20 ms (33 ms no `PK_EV_DRAW`).
- Desenhe só dentro do `PK_EV_DRAW`; peça um com `request_draw()`.
- A memória vem de `alloc()`, contada contra o `psram_budget_kb`.
- Todo texto visível vem de `text(chave)`.
- Converse com a metade do client usando `send()`; as respostas chegam como `PK_EV_MESSAGE`.

Uma extension é igual, mas exporta `pockon_extension` e chama `provide()` no `init` para cada capability do manifest
dela.

## 7. Compile e empacote

**(ferramenta)** `pockon pack meu-plugin/` vai compilar cada pasta de código num ELF relocável, compilar as
traduções, converter as imagens, conferir tudo contra os esquemas e gravar `meu-plugin.pockon`.

Hoje, à mão:

1. Compile o código como um projeto ELF do ESP-IDF, como o [`bench/plugin-client`](../bench/plugin-client): ele usa
   o `project_elf()` do `espressif/elf_loader`, então a saída é um ELF relocável que roda na PSRAM.
2. Empacote com o [`bench/tools/pack.py`](../bench/tools/pack.py), que grava o cabeçalho de pacote testado (marca,
   versão da API do core, tamanho, CRC, nome) seguido do ELF.

## 8. Teste

1. **No seu computador:** valide o manifest e as traduções contra os esquemas
   (`python tools/check_plugin.py meu-plugin/` **(ferramenta)**).
2. **No simulador (ferramenta):** rode o plugin em todas as placas e perfis de teste. As telas têm de caber na menor
   e nas redondas, nos dois idiomas.
3. **Num gadget:** instale pelo USB no modo desenvolvedor e use. Confira se nada piorou em relação a sem o plugin: RAM
   interna livre, tempo de quadro, tempo de uma fala. O core registra esses números a cada minuto na porta serial e
   manda para o serviço.

Hoje, à mão: grave o pacote na área de plugins com o esptool, como descrito no
[`bench/README.md`](../bench/README.md).

## 9. Publique

Veja [Publicar um plugin](publishing-a-plugin.pt-BR.md): no catálogo deste repositório, ou dos seus próprios
servidores seguindo as mesmas regras.

## Erros comuns

| O que aparece no gadget | Causa |
|---|---|
| "O plugin precisa de um core mais novo" | o `core_api` está acima do core do gadget: atualize o core, ou baixe a versão se não usa a API nova |
| "Falta a capability X" | algo em `requires` não existe neste gadget: instale o plugin que a oferece, ou passe para `optional` |
| "Plugin lento" | o `on_event` passou de 20 ms várias vezes: tire trabalho do desenho, use timers |
| "O plugin travou e foi desligado" | o seu código travou por mais de 3 s: o core reiniciou sem ele. Confira laços e esperas |
| Texto em inglês com o gadget em português | falta uma chave no `pt-BR.json` |
