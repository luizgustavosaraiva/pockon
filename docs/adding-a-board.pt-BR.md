# Acrescentar uma placa

[English](adding-a-board.md) · **Português**

Este guia é para quem quer que o Pockon rode numa placa nova. Uma placa não é um plugin: é a descrição do hardware
com que o core é compilado, mais os documentos que deixam qualquer pessoa comprar, gravar e usar a placa. Leia
[Conceitos](concepts.pt-BR.md) antes.

A regra que decide todo pull request de placa: **o desempenho de hoje é o piso.** Uma placa nova não pode deixar o
core pior nas placas que já funcionam, e ela mesma precisa chegar aonde a placa de referência
([Waveshare ESP32-S3-LCD-1.54](../boards/waveshare/esp32-s3-lcd-1.54/README.pt-BR.md)) chega.

Os passos marcados com **(ferramenta)** descrevem ferramentas que ainda não existem neste repositório. Até o core ser
extraído, os comandos abaixo rodam no firmware do Agentes Charm, que tem a mesma organização.

## 1. Confira os requisitos

O que o core precisa hoje:

| Parte | Requisito | Por quê |
|---|---|---|
| Chip | ESP32-S3 | o único chip para o qual o core e os plugins são compilados |
| PSRAM | 8 MB ou mais, octal | o código e os dados dos plugins, o TLS e os buffers da tela ficam nela |
| Flash | 16 MB ou mais | dois espaços de 4 MB para o core (volta atrás) e o resto para plugins |
| Tela | colorida, com a área ativa conhecida em mm | as fontes e os alvos de toque saem da densidade |
| Toque | obrigatório | toda tela tem saída pelo toque; botões são atalhos |
| Alto-falante | codec I2S e amplificador | respostas faladas, sons, bipar para achar o gadget |
| Microfone | por um codec I2S | segurar para falar, ligações |
| Botão BOOT | no GPIO0 | falar, e o caminho para o modo de gravação |
| USB | o USB Serial/JTAG do próprio chip | gravação e console serial |
| Bateria | uma célula Li-ion com a tensão num pino de ADC, e um pino de trava de energia | nível da bateria, desligar |
| Sensor de movimento | opcional | gestos; sem ele, o core os esconde |
| Botões PLUS e PWR | opcionais | atalhos; um PWR que corta a energia simplesmente não é lido |

Drivers que o core tem hoje:

| Parte | Chips |
|---|---|
| Tela | ST7789 por SPI |
| Toque | CST816 por I2C (barramento dividido ou pinos próprios) |
| Áudio | ES8311 (alto-falante, e microfone quando sozinho), ES7210 (microfones) |
| Sensor de movimento | QMI8658 |

Se a sua placa usa outro chip (por exemplo uma tela redonda AMOLED com CO5300 ou SH8601 por QSPI), o driver entra
antes na camada de porta do core, num pull request só dele. Driver nunca é uma extension: veja
[Conceitos](concepts.pt-BR.md#extension). Abra uma issue antes de escrever.

## 2. Conheça o seu hardware

1. Pegue o esquemático e a tabela de pinos do fabricante. Use só fontes oficiais: a wiki, a página da loja e o
   esquemático do fabricante.
2. Compare com o firmware que veio na placa, quando o código ou a definição da placa dele é público.
3. Faça o backup da flash inteira antes de gravar qualquer coisa:

   ```sh
   esptool --chip esp32s3 read-flash 0 0x1000000 backup.bin
   ```

   A cópia tem o Wi-Fi e as chaves de fábrica. Guarde só para você, nunca num repositório ou numa issue.
4. Ache a **área ativa** do painel na folha de dados dele (a parte que acende, não o vidro). Sem ela o build para.

## 3. Crie a pasta

```
boards/<fabricante>/<modelo>/
├── README.md
├── README.pt-BR.md
└── board.json
```

- `<fabricante>`: o nome do fabricante em minúsculas (`waveshare`, `spotpear`).
- `<modelo>`: o nome que o próprio fabricante dá ao produto, em minúsculas, com os pontos e traços dele
  (`esp32-s3-lcd-1.54`).
- O **build id** vai no `board.json` como `id`: letras minúsculas, números e traços, no máximo 31 caracteres,
  normalmente `<fabricante>-<modelo curto>` (`waveshare-154`). Ele nunca muda depois da primeira versão, porque as
  atualizações o conferem.

## 4. Escreva o board.json e o README

O `board.json` segue o [`schemas/board.schema.json`](../schemas/board.schema.json). Copie um dos arquivos que já
existem e troque cada valor. Todo pino tem de vir do seu cabeçalho de pinos, toda especificação do cabeçalho, do
firmware ou de uma página oficial. Quando não der para conferir algo, escreva `"to confirm"` onde o schema permite e
liste o item em `to_confirm`. Nunca chute.

```json
{
  "$schema": "../../../schemas/board.schema.json",
  "id": "<build-id>",
  "maker": "<fabricante>",
  "model": "<modelo>",
  "title": "<Fabricante Modelo>",
  "chip": "esp32s3",
  "flash_mb": 16,
  "psram_mb": 8,
  "screen": { "controller": "…", "interface": "…", "width_px": 0, "height_px": 0, "diagonal_in": 0,
              "active_width_mm": 0, "px_per_mm": 0, "round": false, "oled": false,
              "touch": { "controller": "…", "bus": "shared" } },
  "audio": { "speaker_codec": "…", "mic_codec": "…", "amplifier": "…", "echo_reference": false },
  "imu": null,
  "battery": { "connector": "…", "charger": "…", "adc_divider": 0, "charge_active_level": 0 },
  "buttons": [{ "name": "BOOT", "gpio": 0, "core": "…" }],
  "usb": "…",
  "pins": { "…": "todo sinal do cabeçalho de pinos" },
  "links": { "docs": "…", "store": "…", "schematic": ["…"], "photo": "…" },
  "status": "experimental",
  "to_confirm": []
}
```

Valide: `python tools/check_board.py boards/<fabricante>/<modelo>/board.json` **(ferramenta)**. O CI valida todo
`board.json` contra o schema.

O README segue os que já existem, com as mesmas seções na mesma ordem:

1. Visão geral, build id, situação, link para uma foto no site do fabricante (sem copiar imagens).
2. Tabela de especificações, com a fonte de cada linha.
3. Botões e o que cada um faz no core.
4. Pinagem: sinal → GPIO → notas, os mesmos números do cabeçalho de pinos.
5. Documentos: wiki, esquemático, folhas de dados.
6. Onde comprar: só a loja oficial do fabricante.
7. Como gravar.
8. O que funciona, e o que não funciona e por quê.

Escreva o par em inglês no mesmo pull request. Confira se todo link abre.

## 5. Compilar

Hoje os pinos ficam num cabeçalho C, um por placa, que só a camada de porta lê. O core vê a placa só por
`board()` (nome, tela, toque, quais botões), nunca pelos pinos. Este é o formato do cabeçalho, com toda macro que a
porta lê (os comentários do código ficam em inglês):

```c
// <Maker> <Model>. <chip>, <PSRAM>, <flash>. Pins checked against <official source>.
#pragma once

#define BOARD_NAME "<build-id>"
#define BOARD_TITLE "<Maker Model>"

// Screen.
#define BOARD_LCD_W <px>
#define BOARD_LCD_H <px>
#define BOARD_LCD_ROUND 0          // 1: round, only the inscribed circle shows
#define BOARD_LCD_OLED 0           // 1: AMOLED
#define BOARD_LCD_WIDTH_UM <um>    // active area width in micrometers, from the panel datasheet
#define BOARD_LCD_SCLK <gpio>
#define BOARD_LCD_MOSI <gpio>
#define BOARD_LCD_CS <gpio>
#define BOARD_LCD_DC <gpio>
#define BOARD_LCD_RST <gpio>
#define BOARD_LCD_BL <gpio>        // backlight (PWM)
#define BOARD_LCD_BL_INVERT 0      // 1: on at low level
#define BOARD_LCD_HZ (40 * 1000 * 1000)

// Power.
#define BOARD_PWR_LATCH <gpio>     // keeps the battery path on; driven high at boot
#define BOARD_BAT_ADC <gpio>
#define BOARD_BAT_DIVIDER <n>      // cell voltage = pin voltage × n
#define BOARD_CHG_STAT <gpio>
#define BOARD_CHG_ACTIVE_LEVEL <0|1>

// Buttons (to GND when pressed). -1: the board doesn't have it.
#define BOARD_BTN_BOOT 0
#define BOARD_BTN_PLUS <gpio or -1>
#define BOARD_BTN_PWR <gpio or -1>
#define BOARD_PWR_USABLE <0|1>     // 0: PWR cuts the power and the chip never sees it

// Audio: I2C to the codecs, I2S for the samples.
#define BOARD_I2C_SDA <gpio>
#define BOARD_I2C_SCL <gpio>
#define BOARD_I2S_MCLK <gpio>
#define BOARD_I2S_BCLK <gpio>
#define BOARD_I2S_WS <gpio>
#define BOARD_I2S_DOUT <gpio>      // to the speaker codec
#define BOARD_I2S_DIN <gpio>       // from the microphone codec
#define BOARD_PA_EN <gpio>         // amplifier enable
#define BOARD_MIC_ES7210 <0|1>     // 1: microphones on an ES7210; 0: on the ES8311
#define BOARD_AEC_REF <0|1>        // 1: the codec returns the speaker signal for echo cancellation

// Motion sensor on the same I2C bus. -1: none.
#define BOARD_IMU_ADDR <0x.. or -1>
#define BOARD_IMU_X 1              // screen axes from chip axes (1 x, 2 y, 3 z; negative flips)
#define BOARD_IMU_Y 2
#define BOARD_IMU_Z 3

// Touch. -1 on SDA/SCL: it shares the codec I2C bus.
#define BOARD_TOUCH_SDA <gpio or -1>
#define BOARD_TOUCH_SCL <gpio or -1>
#define BOARD_TOUCH_RST <gpio>
#define BOARD_TOUCH_INT <gpio or -1>
```

Hoje, no firmware de onde o core vem, uma placa é:

1. `boards/<build-id>/board.h`, o cabeçalho acima;
2. `boards/<build-id>/sdkconfig.defaults`, que escolhe a placa no menu do build;
3. uma entrada na escolha de placa do `main/Kconfig.projbuild` e um `#include` em `ports/esp32/board.h`.

Quando o core for extraído, o cabeçalho será gerado do `board.json` ou ficará ao lado dele **(ferramenta)**, para os
pinos serem escritos uma vez só.

Compile com o **ESP-IDF v6.1.1**
([guia de instalação](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html)):

```sh
tools/build.sh <build-id>
```

O script confere que o core não mexe direto no hardware, compila em `build/<build-id>/` e confere que o binário traz
`AGBOARD=<build-id>`. Compile também todas as outras placas: a sua mudança não pode quebrá-las.

## 6. Rode o simulador e os testes de perfil

O simulador compila o core de verdade para o computador e lê o mesmo cabeçalho de pinos, então mostra a sua tela no
tamanho e no formato reais, só com os botões que a sua placa tem.

```sh
sim/build.sh
bun sim/host.ts --board <build-id>              # abra a página que ele mostra e use o gadget
bun sim/test.ts --fake --board <build-id>       # todos os passos de teste contra o servidor de teste
```

Todos os passos têm de passar: pareamento, falar, ligações, apps, menus, Wi-Fi, o autoteste, as telas e as
atualizações. Os testes apertam os botões pelo nome, então funcionam em qualquer tamanho de tela. Olhe os prints em
`sim/out/<build-id>/`: nada cortado, nada fora de uma tela redonda, texto legível nos dois idiomas.

O simulador não cobre os drivers, o sono, o consumo nem o tempo real. Isso é o próximo passo.

## 7. Teste no aparelho

Faça cada linha numa placa de verdade, na bateria e no USB, em inglês e em português.

| Área | O que conferir |
|---|---|
| Tela | cores certas (Ajustes › Testar a placa), sem deslocamento, sem rasgos; o brilho muda |
| Alvos de toque | todo botão com pelo menos 7 mm: nesta tela, pelo menos `7 × px_per_mm` pixels; o toque cai onde o dedo encosta, bordas incluídas |
| Saída de áudio | respostas faladas e sons limpos em todo volume, sem estalo quando o amplificador liga |
| Entrada de áudio | segurar para falar é entendido; uma ligação funciona; cancelamento de eco se a placa tem referência de eco |
| Botões | cada botão que a placa tem faz o que o README diz; nenhuma tela depende só de um botão |
| Sono e despertar | a tela apagada na bateria deixa o chip cochilar; qualquer botão acorda; o toque funciona depois de acordar |
| Bateria | o nível bate com um multímetro; a carga aparece; tirar o USB mantém a placa ligada |
| Desligar | pelos Ajustes (e pelo PWR se ele é lido); no USB a placa dorme até o botão de acordar |
| Wi-Fi | configuração pelo portal e pelo cabo; reconecta depois que a rede cai |
| Atualizações e volta atrás | uma atualização instala; uma atualização com defeito volta sozinha ao core anterior |
| Modo seguro | um plugin que trava é pego, o gadget reinicia sem ele e a tela diz por quê |
| Gestos | só com sensor de movimento: chacoalhar, pegar para acender, virar para baixo |

## 8. Meça

Anexe estes números ao pull request, da sua placa e da placa de referência, com a mesma versão do core, na mesma
rede, três boots de cada. Nada pode ficar pior que na placa de referência sem um motivo que um mantenedor aceite.

| Medida | De onde vem | Placa de referência hoje (Charm 0.27.1, `-O2`) |
|---|---|---|
| RAM interna livre rodando, e o mínimo | o registro de minuto do core na porta serial | 164 KB (mínimo 110 KB) |
| Tempo de quadro da tela principal | o mesmo registro | 7 a 9 ms |
| Do boot até conectado | o mesmo registro | 8,2 a 10,2 s, conforme o Wi-Fi |
| Tamanho do binário | `idf.py size` | 1.969.280 bytes |

Os números vêm de [Benchmarks](benchmarks.pt-BR.md).

## 9. Fotos

Anexe ao pull request, não ao repositório:

- a placa, frente e verso;
- o gadget rodando o core: a tela principal, os Ajustes e uma resposta;
- um print tirado pelo core da mesma tela, para comparar com a foto.

Esconda o que for pessoal na tela, como nomes de Wi-Fi ou de contas.

## 10. Abra o pull request

O pull request traz, num lugar só:

- `boards/<fabricante>/<modelo>/` com `board.json`, `README.md` e `README.pt-BR.md`;
- o cabeçalho de pinos e a entrada no build;
- uma linha nova na tabela de [`boards/README.pt-BR.md`](../boards/README.pt-BR.md) e no par em inglês;
- a lista do passo 7, com cada linha marcada;
- as medidas do passo 8 e as fotos do passo 9.

Regras da revisão:

- Um mantenedor confere cada pino e cada especificação com as fontes oficiais do README.
- O CI tem de ficar verde: toda placa compila, os testes do simulador passam em toda placa e perfil, todo
  `board.json` é válido, todo link abre, todo documento tem o par em português.
- Uma placa nova começa como `experimental`. Ela passa a `supported` quando toda a lista passa numa placa que um
  mantenedor pode testar, ou em duas placas de pessoas diferentes.
- Uma placa que fica para trás (falha na lista numa versão nova do core e ninguém conserta) volta a
  `experimental`, e o binário dela deixa de ser publicado até o conserto.
- Nenhum driver novo no mesmo pull request da placa: os drivers vêm antes, sozinhos.
