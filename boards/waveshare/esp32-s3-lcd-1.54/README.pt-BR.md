# Waveshare ESP32-S3-LCD-1.54

[English](README.md) · **Português**

A placa de referência. Toda medida da documentação vem dela, e toda mudança no core é comparada com ela. Ela tem
tudo o que o core usa: toque, três botões, dois microfones, alto-falante, sensor de movimento e bateria.

| | |
|---|---|
| Build id | `waveshare-154` |
| Situação | suportada |
| Especificação para máquinas | [`board.json`](board.json) |
| Foto | [foto do produto em waveshare.com](https://www.waveshare.com/media/catalog/product/cache/1/image/800x800/9df78eab33525d08d6e5fb8d27136e95/e/s/esp32-s3-lcd-1.54-1.jpg) |

> **Compre a versão com toque.** A Waveshare vende esta placa com e sem toque. O core precisa do toque, então
> escolha a **ESP32-S3-Touch-LCD-1.54** (com bateria) ou a **ESP32-S3-Touch-LCD-1.54-EN** (sem bateria). As
> versões sem "Touch" no nome não funcionam com o Pockon.

## Especificações

| Parte | Valor | Fonte |
|---|---|---|
| Chip | ESP32-S3R8, dois núcleos Xtensa LX7 até 240 MHz, Wi-Fi 2,4 GHz, Bluetooth 5 LE | docs da Waveshare |
| Flash | 16 MB | docs da Waveshare, configuração do firmware |
| PSRAM | 8 MB, octal, dentro do encapsulamento do chip | docs da Waveshare, configuração do firmware |
| Tela | LCD IPS de 1,54", 240 × 240, ST7789 por SPI de 4 fios a 40 MHz | docs da Waveshare, cabeçalho da placa |
| Área ativa | 27,72 × 27,72 mm | página da loja da Waveshare |
| Densidade | 8,66 px/mm, então um alvo de toque de 7 mm tem pelo menos 61 px | calculada das duas linhas acima |
| Toque | CST816, no mesmo barramento I2C dos codecs | docs da Waveshare, cabeçalho da placa |
| Alto-falante | codec ES8311 → amplificador NS4150B → alto-falante num conector MX1.25 | docs da Waveshare, cabeçalho da placa |
| Microfones | 2, por um ADC ES7210 | docs da Waveshare, cabeçalho da placa |
| Sensor de movimento | QMI8658 (acelerômetro e giroscópio), endereço I2C 0x6B; o core usa só o acelerômetro | docs da Waveshare, cabeçalho da placa |
| Bateria | Li-ion 3,7 V num conector MX1.25 de 2 pinos; 1000 mAh nas versões sem "-EN" | página da loja da Waveshare |
| Carga | carregador ETA6098; estado da carga no GPIO3 (baixo enquanto carrega) | esquemático, cabeçalho da placa |
| Leitura da bateria | ADC no GPIO1, tensão da célula dividida por 3 | cabeçalho da placa |
| Botões | BOOT, PLUS, PWR (todos lidos pelo core) | cabeçalho da placa |
| USB | USB-C, o USB Serial/JTAG do próprio chip: gravação e console serial | docs da Waveshare, configuração do firmware |
| Outros | entrada microSD, pontos de I2C e UART (o core não usa) | docs da Waveshare |

## Botões

O que cada botão faz no core hoje. Uma bridge pode dar outros sentidos aos botões nas próprias telas, mas toda tela
também tem saída pelo toque.

| Botão | GPIO | Apertar | Segurar |
|---|---|---|---|
| BOOT | 0 | entra ou confirma nos menus; dois toques rápidos ligam para o agente | fala (até 30 s), soltar envia |
| PLUS | 4 | próximo agente ou próximo item; cancela uma gravação | abre os Ajustes |
| PWR | 5 | apaga ou acende a tela; volta nos menus | 3 s: desliga (também nos Ajustes) |

Desligada mas no USB, a placa dorme até o PWR ser apertado.

## Pinagem

Todo sinal que o core usa, tirado do cabeçalho da placa (`board.h`).

| Sinal | GPIO | Notas |
|---|---|---|
| LCD SCLK | 38 | relógio do SPI |
| LCD MOSI | 39 | dados do SPI |
| LCD CS | 21 | |
| LCD DC | 45 | |
| LCD RST | 40 | |
| Luz de fundo do LCD | 46 | PWM, acende em nível alto |
| Trava de energia | 2 | mantém o caminho da bateria ligado; sobe no boot |
| ADC da bateria | 1 | tensão da célula ÷ 3 |
| Estado da carga | 3 | baixo enquanto carrega |
| BOOT | 0 | vai ao GND quando apertado |
| PLUS | 4 | vai ao GND quando apertado |
| PWR | 5 | vai ao GND quando apertado |
| I2C SDA | 42 | codecs, toque e sensor de movimento dividem este barramento |
| I2C SCL | 41 | |
| I2S MCLK | 8 | |
| I2S BCLK | 9 | |
| I2S WS | 10 | |
| I2S DOUT | 12 | para o ES8311 (alto-falante) |
| I2S DIN | 11 | do ES7210 (microfones) |
| Liga o amplificador | 7 | NS4150B |
| Reset do toque | 47 | CST816 |

Outros pinos da placa, pela [pinagem da Waveshare](https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54#pinout-definition),
que o core não usa hoje: interrupção do toque (GPIO48), interrupção do sensor de movimento (GPIO6), microSD (GPIO13
a 18), UART (GPIO43, 44) e USB (GPIO19, 20).

## Documentos

| Documento | Link |
|---|---|
| Docs da Waveshare (especificações, pinagem, exemplos) | <https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54> |
| Página de recursos | <https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54/Resources-And-Documents> |
| Esquemático (PDF) | <https://files.waveshare.com/wiki/ESP32-S3-Touch-LCD-1.54/ESP32-S3-LCD-1.54-Schematic.pdf> |
| Código de exemplo | <https://github.com/waveshareteam/ESP32-S3-Touch-LCD-1.54> |
| Folha de dados do ESP32-S3 | <https://documentation.espressif.com/esp32-s3_datasheet_en.pdf> |
| ST7789V2 (tela) | <https://files.waveshare.com/wiki/common/ST7789V2.pdf> |
| CST816 (toque) | <https://files.waveshare.com/wiki/common/CST816S_Datasheet_EN.pdf> |
| ES8311 (codec do alto-falante) | <https://files.waveshare.com/wiki/common/ES8311.DS.pdf> |
| ES7210 (ADC dos microfones) | <https://files.waveshare.com/wiki/common/ES7210-datasheet.pdf> |
| QMI8658 (sensor de movimento) | <https://files.waveshare.com/wiki/common/QMI8658C.pdf> |

## Onde comprar

Na loja oficial da Waveshare: <https://www.waveshare.com/esp32-s3-lcd-1.54.htm>. Escolha uma versão com "Touch"
no nome.

## Como gravar

**Pelo navegador.** A página de instalação grava o core e, se você quiser, um plugin pelo USB, no Chrome ou no
Edge. A página ainda não foi publicada.

**Com o esptool.** Ligue a placa com um cabo USB de dados e grave a imagem completa (bootloader, tabela de partições
e core) no endereço 0:

```sh
esptool --chip esp32s3 write-flash 0 <imagem-completa>.bin
```

Se nenhuma porta aparecer, segure o BOOT enquanto liga a placa e tente de novo. A
[página de gravação da Waveshare](https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54/Firmware-Flashing) mostra o
mesmo com a ferramenta dela.

Antes de gravar por cima do firmware de fábrica, dá para guardar uma cópia inteira da flash:
`esptool --chip esp32s3 read-flash 0 0x1000000 backup.bin`. A cópia tem o Wi-Fi e as chaves de fábrica: guarde só
para você.

**Para desenvolvedores.** Compile com o **ESP-IDF v6.1.1**
([guia de instalação](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html)) usando
o build id `waveshare-154`. Os passos estão em [Acrescentar uma placa](../../../docs/adding-a-board.pt-BR.md#5-compilar).

Organização da flash (16 MB): dois espaços de 4 MB para o core, para uma atualização poder voltar atrás, e cerca de
7,9 MB para plugins e os assets deles.

## O que funciona

| Função | Situação |
|---|---|
| Tela, toque, todas as telas do core | funciona |
| Falar (BOOT), ouvir a resposta, ligações | funciona |
| Nível da bateria e carga | funciona |
| Gestos de movimento: chacoalhar, pegar para acender, virar para baixo | funciona (QMI8658) |
| Sono leve na bateria com a tela apagada; qualquer botão acorda | funciona |
| Desligar: na bateria a trava cai; no USB o chip dorme até o PWR | funciona |
| Configurar o Wi-Fi, atualizações com volta atrás, modo seguro | funciona |
| Falar por cima do agente numa ligação (cancelamento de eco) | **não**: a referência de eco voltaria pelo terceiro canal do ES7210, que só chega em TDM, e o TDM na entrada estragava o relógio do I2S. Interrompa pelo toque ou por um botão. |
| microSD | o core não usa |
