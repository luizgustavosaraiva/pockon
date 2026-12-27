# Criar um plugin

[English](creating-a-plugin.md) · **Português**

Do zero a um plugin rodando num gadget. O exemplo, [`plugins/dice`](../plugins/dice), é um plugin inteiro num arquivo C:
uma tela, um botão, um timer, um som, dois idiomas e um valor que sobrevive a reiniciar. Copie para começar.

Só quer avisar, pedir uma aprovação ou mostrar uma mensagem de um agente? Não precisa de plugin: use a
[API](api.pt-BR.md) ou o [MCP](mcp.pt-BR.md).

## 1. Do que você precisa

- **ESP-IDF v6.1.1**, pelo compilador e para instalar por USB: o
  [guia](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html) da Espressif. Só para o
  simulador, qualquer compilador C serve.
- **Python 3.10 ou mais novo.**
- Uma [placa suportada](../boards/README.pt-BR.md) com o firmware do Pockon, ou o simulador ([`sim/`](../sim)).

## 2. A pasta

Copie `plugins/dice` e mude o `manifest.json`: o `id`, a `version`, o `author` e as
[`permissions`](plugin-package.pt-BR.md#permissões) de que ele precisa. O [`plugins/level`](../plugins/level) é um exemplo que
usa uma. O que é cada arquivo, em
[Pacote do plugin](plugin-package.pt-BR.md#pasta-de-código).

## 3. Os textos

`translations/en.json` e `translations/pt-BR.json`, com as mesmas chaves. `name` é o que a pessoa vê nos apps:

```json
{ "name": "Olá", "hi": "Dar oi" }
```

## 4. O código

```c
#include "pockon/plugin.h"

static const pk_api_t *api;
static uint32_t times;

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

static void on_event(const pk_event_t *ev) {
  if (ev->kind == PK_EV_START) api->get("times", &times, sizeof times);
  if (ev->kind == PK_EV_ACTION) {
    times++;
    api->set("times", &times, sizeof times);
    api->cue(PK_CUE_DONE);
    api->redraw();
  }
  if (ev->kind != PK_EV_DRAW) return;
  api->title(api->t("name"));
  api->button(PK_PLACE_ONE, PK_BUTTON_MAIN, api->t("hi"), 1);
}

PK_PLUGIN(init, on_event)
```

A API inteira e as regras estão em [API do core](core-api.pt-BR.md). As três que mais importam: voltar rápido, desenhar
só em `PK_EV_DRAW` e nunca escrever uma frase no código.

`title` e `button` se posicionam sozinhos na tela quadrada e na redonda. Para desenhar entre eles, peça o tamanho ao
`canvas` e, na redonda, a largura livre ao `span`.

## 5. O ícone

Para uma plataforma ou app que já tem um, `icon.png`: o ícone dela mesma, quadrado, de 128 a 1024 px. Não desenhe outro.

Para algo novo, `icon.txt`, 16 linhas de 16 letras, na pixel art do [design system](design-system.pt-BR.md). `#` recebe a cor do texto; as
outras estão em [Pacote do plugin](plugin-package.pt-BR.md#o-arquivo).

Para dar sons próprios a ele, veja [Sons](plugin-package.pt-BR.md#sons).

## 6. Compilar e testar no simulador

```sh
sim/build.sh
python tools/plugin.py build my-plugin --chip host
python tools/plugin.py install -s /tmp/gadget my-plugin/build/my-plugin-host.pockon
bun sim/host.ts --board waveshare-154 --state /tmp/gadget
```

Olhe em todas as placas, quadrada e redonda, nos dois idiomas. Depois de compilar de novo, instale de novo e reinicie o
simulador.

## 7. No gadget

```sh
. $IDF_PATH/export.sh
python tools/plugin.py build my-plugin
python tools/plugin.py install -p /dev/ttyACM0 my-plugin/build/my-plugin.pockon
```

O gadget reinicia e pergunta se pode: ele não tem assinatura, então o botão é vermelho. No console USB,
`PLUGIN my-plugin 1.0.0: not signed, on` diz que foi encontrado, e o que o código manda ao
`log` sai ali também. Com um [build debug](debug.pt-BR.md), `open my-plugin` e `shot` mostram a tela dele.

## Erros comuns

| O que você vê | Por quê |
|---|---|
| `it calls X, which the core does not lend` | Só as funções de [`plugin_lent.h`](../gadget/include/pockon/plugin_lent.h) existem no gadget |
| "Precisa de uma versão mais nova" no gadget | Foi compilado com uma API mais nova: atualize o gadget |
| `it did not ask for X` no console | Falta a permissão no manifesto |
| Nada é desenhado | Desenhar fora de `PK_EV_DRAW` não faz nada: chame `redraw` e desenhe lá |
| "Está lento" | Um evento demorou demais várias vezes: faça menos em cada um, com um `timer` |
| "Travou" ou "quebrou" | Um laço sem fim, ou um endereço errado. O console mostra onde quebrou |
| A chave no lugar do texto | Ela falta nas traduções |

## Compartilhar

Para ele aparecer bem numa loja, dê a ele uma pasta `store/` com as palavras e as imagens
([O que a loja mostra](plugin-package.pt-BR.md#o-que-a-loja-mostra)); o `python3 design/shop.py plugins/<id>` desenha o banner.

Ponha o `.pockon` numa release do seu repositório no GitHub e dê o link às pessoas, ou peça um lugar na loja:
[Publicar um plugin](publishing-a-plugin.pt-BR.md). Você não assina nada.
