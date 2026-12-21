# API do core

[English](core-api.md) · **Português**

Isto é o que o core oferece ao código dos plugins (bridges e extensions) e as regras que esse código cumpre. A API em
C é [`gadget/include/pockon/plugin.h`](../gadget/include/pockon/plugin.h). Os termos estão em
[Conceitos](concepts.pt-BR.md).

Estado: rascunho, versão 0. Sem compromisso de compatibilidade até a versão 1.

## Camadas

| Camada | Quem escreve | O que tem |
|---|---|---|
| Board | o projeto | pinos e chips de uma placa |
| Porta (`ports/esp32`, `ports/sim`) | o projeto | o aparelho: Wi-Fi, tela, áudio, flash, energia |
| Core | o projeto | conexão, voz, kit de tela, gestos, sono, atualização, capabilities, idiomas, carregador de plugins |
| Código de plugin (bridges, extensions) | o projeto e quem contribuir | o que um client ou uma extension precisa, pela API |

O código de plugin só enxerga o core, pela API. Ele não sabe qual placa nem qual porta está embaixo, e por isso um
plugin serve a todas as placas do mesmo chip.

Essa divisão já existe no firmware do Agentes Charm (`core/`, `ports/`, `boards/`, conferida por
`tools/check_core.sh`). O Pockon acrescenta a camada de plugins por cima.

## O que o código de plugin pode fazer

- **Desenhar qualquer tela**, em unidades de tela: retângulos, texto nas fontes do core, imagens dos assets. O core
  converte para os pixels de cada painel, com a fonte certa para a densidade.
- **Ter telas e abas próprias**, com a pilha de navegação do core. O gesto de voltar é sempre do core.
- **Substituir a tela inicial, o rosto, os menus e as telas das capabilities do core** (`override`). O modo seguro e
  a atualização nunca podem ser substituídos.
- **Usar capabilities** do core e das extensions, pedidas pelo nome (`capability`).
- **Oferecer capabilities** (só extensions, com `provide`).
- **Mostrar texto no idioma do gadget** (`text`), a partir das traduções do plugin.
- **Ler assets em pedaços** (`asset_open`, `asset_read`), para mídia grande nunca encher a memória.
- **Conversar com a metade do client no serviço** (só bridges: `send` e `PK_EV_MESSAGE`), em JSON ou binário.
- **Guardar ajustes pequenos** (`kv_get`, `kv_set`), separados por plugin.

## Regras do código de plugin

Estas regras protegem o desempenho de hoje, que é o piso do projeto.

1. **Só roda em eventos.** O core chama `on_event` e espera a volta. Nada de laço próprio, tarefa própria ou espera
   ativa. Para algo periódico, `timer_start`.
2. **Volta rápido.** Um evento comum tem de voltar em até 20 ms, e um `PK_EV_DRAW` em até 33 ms (30 quadros por
   segundo). Se passar disso várias vezes seguidas, o core marca o plugin como lento na tela. Se travar (mais de 3 s),
   o watchdog reinicia o gadget sem aquele plugin e a tela diz qual plugin falhou e o que fazer.
3. **Memória só pela API.** `alloc` entrega PSRAM e conta contra o `psram_budget_kb` do manifest. A RAM interna é do
   core (Wi-Fi, TLS, áudio, tela, Bluetooth); o código de plugin não tem acesso a ela.
4. **Nada de interrupções nem de gravar na flash.** O código de plugin não registra rotina de interrupção nem grava
   na flash direto. Ajustes vão por `kv_set`.
5. **O core decide o sono.** O código de plugin não impede a tela de apagar nem o gadget de dormir. Ele recebe
   `PK_EV_SLEEP` e `PK_EV_WAKE`.
6. **Tudo na tela.** Um erro no código de plugin vira uma tela com o motivo e o que fazer, nunca um estado preso.
7. **Todo texto visível vem das traduções.** Nada de frase escrita no código: use `text(chave)`. O texto que vem do
   client (a resposta de um agente) já chega no idioma do gadget. Veja [Idiomas](languages.pt-BR.md).

## Capabilities

Uma capability é uma tabela de funções com nome. O código pede com `capability("voice.talk", 1)` e recebe a tabela,
ou `NULL` se ninguém oferece.

Capabilities que o core oferece:

| Nome | O que faz | Situação |
|---|---|---|
| `voice.talk@1` | segurar para falar e ligações com um alvo do client | existe no Charm |
| `notice.show@1` | aviso com rosto, texto e OK | existe no Charm |
| `reminder@1` | lembretes por hora e por lugar | existe no Charm |
| `timer@1` | timers com nome | existe no Charm |
| `focus@1` | modo foco | existe no Charm |
| `place@1` | Casa e Trabalho pela rede Wi-Fi | existe no Charm |
| `recording@1` | gravar conversa ou reunião, com ata | existe no Charm |
| `morning@1` | o resumo ao acordar | existe no Charm |
| `find@1` | bipar para achar o gadget | existe no Charm |
| `display.video@1` | tocar um asset H.264 na tela | depois, por pull request |

Uma extension oferece as próprias capabilities no `init`:

```c
static const band_v1_t band = {.heart_rate = read_heart_rate};

static bool init(const pk_api_t *api) {
  return api->provide("band.heart_rate", 1, &band);
}

const pk_extension_t pockon_extension = {
  .magic = PK_EXTENSION_MAGIC, .api_major = PK_API_MAJOR, .api_minor = 2, .init = init,
};
```

O manifest tem de listar os mesmos nomes em `provides`. O core recusa instalar um plugin cujas capabilities tenham o
mesmo nome de outras já oferecidas.

Nomes de capability são minúsculos, com um ponto entre a área e a função. As tabelas de funções só crescem no fim;
uma mudança que quebra ganha uma versão principal nova, e a antiga continua disponível enquanto houver plugins usando.

## Linguagens: C e Rust

O código de plugin é nativo. Os plugins oficiais são em C. O Rust (`no_std`) funciona pela mesma API e foi testado no
gadget:

| | C (`-O2`) | Rust (`opt-level=3`) |
|---|---|---|
| Custo por evento numa bridge | 5,8 µs | 6,1 µs |
| Trabalho pesado (desenhar um quadro 240x240) | 6,8 ms | 9,4 ms |

Para uma bridge a diferença não importa, então o autor escolhe. O trabalho pesado (vídeo, desenho) mora no core, em
C. O Rust precisa de dois ajustes de compilação neste chip, documentados em `bench/rust/`. WebAssembly e linguagens de
script ficam de fora pelo custo de memória e processador.

## Vários plugins

- Vários plugins podem estar instalados; ocupam só flash.
- Uma bridge ativa por vez. A troca manda `PK_EV_STOP` para a que sai, depois `init` e `PK_EV_START` para a que
  entra.
- As extensions de todos os plugins habilitados carregam quando o gadget liga.
- Duas bridges ativas ao mesmo tempo só se um teste mostrar que o hardware aguenta.
