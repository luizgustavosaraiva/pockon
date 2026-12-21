# Spotpear ESP32-S3-AI-1.54-MUMA

[English](README.md) · **Português**

Uma placa pequena e barata, com tela do mesmo tamanho da placa de referência. Ela tem toque, um codec só para o
alto-falante e o microfone, e só o botão BOOT chega ao chip. O PWR dela corta a energia direto, então o core faz
tudo pelo toque. Ela não tem sensor de movimento.

A Spotpear a vende como "ESP32-S3 AI 1.54 inch LCD Display TouchScreen N16R8 muma" (modelo ESP32-S3-AI-1.54-MUMA).

| | |
|---|---|
| Build id | `spotpear-154-muma` |
| Situação | suportada |
| Especificação para máquinas | [`board.json`](board.json) |
| Foto | [foto do produto em spotpear.com](https://cdn-static.spotpear.com/uploads/picture/product/esp32/ESP32-S3-AI-1.54-MUMA/0%E9%A6%96%E5%9B%BE1-ESP32-S3-AI-1.54-MUMA-01-1.jpg) |

> **Compre a versão com toque.** A placa vem em branco (W) e preto (B), com e sem toque. O core precisa do toque,
> então escolha a **sp-esp32-s3-1.54-muma-W-Touch** ou a **sp-esp32-s3-1.54-muma-B-Touch**. Nenhuma delas vem com
> bateria.

## Especificações

| Parte | Valor | Fonte |
|---|---|---|
| Chip | ESP32-S3 (N16R8), Wi-Fi 2,4 GHz | página da loja da Spotpear, esquemático |
| Flash | 16 MB | cabeçalho da placa, nome do produto (N16R8) |
| PSRAM | 8 MB, octal | cabeçalho da placa, nome do produto (N16R8) |
| Tela | LCD de 1,54", 240 × 240, ST7789 por SPI a 40 MHz | wiki da Spotpear, cabeçalho da placa |
| Área ativa | 27,72 mm de largura (a confirmar com uma folha de dados do painel da Spotpear) | cabeçalho da placa |
| Densidade | 8,66 px/mm, então um alvo de toque de 7 mm tem pelo menos 61 px | calculada das duas linhas acima |
| Toque | CST816, em pinos I2C só dele | wiki da Spotpear, cabeçalho da placa |
| Alto-falante | codec ES8311 → amplificador NS4150B → alto-falante | esquemático, cabeçalho da placa |
| Microfone | pelo mesmo ES8311; quantidade de microfones a confirmar | cabeçalho da placa |
| Cancelamento de eco | sim: o ES8311 devolve a própria saída no canal direito do I2S | cabeçalho da placa |
| Sensor de movimento | nenhum | cabeçalho da placa |
| Bateria | não vem junto (400 mAh no 1.54-PCBA-BIG-KIT); conector a confirmar | página da loja da Spotpear |
| Carga | pelo USB; luz vermelha enquanto carrega; chip carregador a confirmar; estado da carga no GPIO41 (alto enquanto carrega) | wiki da Spotpear, cabeçalho da placa |
| Leitura da bateria | ADC no GPIO1, tensão da célula dividida por 2 | cabeçalho da placa |
| Botões | BOOT (lido pelo core), PWR (corta a energia, não é lido) | cabeçalho da placa, wiki da Spotpear |
| USB | o USB Serial/JTAG do próprio chip: gravação e console serial; tipo do conector a confirmar | configuração do firmware |
| Outros | entrada microSD (o core não usa) | wiki da Spotpear |

## Botões

| Botão | GPIO | O que faz |
|---|---|---|
| BOOT | 0 | segurar fala; dois toques rápidos ligam para o agente; segurar encerra uma ligação; acorda a placa desligada no USB |
| PWR | nenhum | liga e desliga a energia da placa no próprio hardware. O core nunca o lê, e nenhuma tela depende dele. |

Não há botão PLUS. Tudo o que o PLUS e o PWR fazem na placa de referência aqui é feito pelo toque: deslizar para o
lado troca de agente, deslizar para baixo ou para a direita volta, segurar o relógio abre os Ajustes, e
**Ajustes › Desligar** desliga a placa.

## Pinagem

Todo sinal que o core usa, tirado do cabeçalho da placa (`board.h`). Os pinos da tela e do toque batem com a
[wiki da Spotpear](https://spotpear.com/wiki/ESP32-S3-AI-1.54-inch-LCD-Display-TouchScreen-N16R8-muma-DeepSeek.html).

| Sinal | GPIO | Notas |
|---|---|---|
| LCD SCLK | 4 | relógio do SPI |
| LCD MOSI | 2 | dados do SPI |
| LCD CS | 5 | |
| LCD DC | 47 | |
| LCD RST | 38 | |
| Luz de fundo do LCD | 42 | PWM, acende em nível **baixo** |
| Trava de energia | 3 | mantém a placa ligada na bateria |
| ADC da bateria | 1 | tensão da célula ÷ 2 |
| Estado da carga | 41 | alto enquanto carrega |
| BOOT | 0 | vai ao GND quando apertado |
| I2C SDA | 15 | ES8311 |
| I2C SCL | 14 | |
| I2S MCLK | 16 | |
| I2S BCLK | 9 | |
| I2S WS | 45 | |
| I2S DOUT | 8 | para o ES8311 |
| I2S DIN | 10 | do ES8311 (microfone à esquerda, referência de eco à direita) |
| Liga o amplificador | 46 | NS4150B |
| SDA do toque | 11 | CST816, barramento próprio |
| SCL do toque | 7 | |
| Reset do toque | 6 | |
| Interrupção do toque | 12 | |

A wiki da Spotpear também lista os pinos do microSD (D3 GPIO13, CMD GPIO18, CLK GPIO17, D0 GPIO21), que o core não
usa.

## Documentos

| Documento | Link |
|---|---|
| Wiki da Spotpear (pinos, firmwares, ferramentas) | <https://spotpear.com/wiki/ESP32-S3-AI-1.54-inch-LCD-Display-TouchScreen-N16R8-muma-DeepSeek.html> |
| Esquemático V2 (PDF) | <https://cdn-static.spotpear.com/uploads/picture/learn/ESP32/esp32-s3-1.54-muma/ESP32-1.54inch-AI-V2.pdf> |
| Esquemático V1 (PDF) | <http://cdn.static.spotpear.cn/uploads/picture/learn/ESP32/sp-esp32-s3-1.54-muma-W/ESP32-1.54inch-AI.pdf> |
| Modelo 3D (STEP) | <https://cdn-static.spotpear.com/uploads/picture/learn/ESP32/sp-esp32-s3-1.54-muma-W/ESP32-1.54inch-AI.step> |
| ST7789 (tela) | <http://cdn.static.spotpear.cn/uploads/picture/learn/ESP32/sp-esp32-s3-1.54-muma-W/ST7789.pdf> |
| CST816 (toque, link da wiki da Spotpear) | <https://files.waveshare.com/wiki/common/CST816S_Datasheet_EN.pdf> |
| ES8311 (codec) | <https://files.waveshare.com/wiki/common/ES8311.DS.pdf> |
| Folha de dados do ESP32-S3 | <https://documentation.espressif.com/esp32-s3_datasheet_en.pdf> |

## Onde comprar

Na loja oficial da Spotpear:
<https://spotpear.com/index.php/shop/ESP32-S3-AI-1.54-inch-LCD-Display-TouchScreen-N16R8-muma-DeepSeek.html>.
Escolha uma versão com "Touch" no nome.

## Como gravar

**Pelo navegador.** A página de instalação grava o core e, se você quiser, um plugin pelo USB, no Chrome ou no
Edge. A página ainda não foi publicada.

**Com o esptool.** Ligue a placa com um cabo USB de dados e grave a imagem completa (bootloader, tabela de partições
e core) no endereço 0:

```sh
esptool --chip esp32s3 write-flash 0 <imagem-completa>.bin
```

Se nenhuma porta aparecer, segure o BOOT enquanto liga a placa e tente de novo.

A placa vem com o firmware da Spotpear. Antes de gravar por cima, guarde uma cópia inteira da flash:
`esptool --chip esp32s3 read-flash 0 0x1000000 backup.bin`. A cópia tem o Wi-Fi e as chaves de fábrica: guarde só
para você. A wiki da Spotpear também oferece o firmware de fábrica para baixar.

**Para desenvolvedores.** Compile com o **ESP-IDF v6.1.1**
([guia de instalação](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html)) usando
o build id `spotpear-154-muma`. Os passos estão em [Acrescentar uma placa](../../../docs/adding-a-board.pt-BR.md#5-compilar).

Organização da flash (16 MB): dois espaços de 4 MB para o core, para uma atualização poder voltar atrás, e cerca de
7,9 MB para plugins e os assets deles.

## O que funciona

Testado em duas placas: tela, toque, falar pelo BOOT e ouvir a resposta, bateria e carga (também fora do USB),
configuração do Wi-Fi (pelo portal e pelo cabo), pareamento, conversa, print da tela, gravação do zero pela página
de instalação e atualizações pelo Wi-Fi.

| Função | Situação |
|---|---|
| Tela, toque, todas as telas do core | funciona, tudo pelo toque |
| Falar (BOOT), ouvir a resposta, ligações | funciona |
| Falar por cima do agente numa ligação (cancelamento de eco) | funciona: o ES8311 dá a referência de eco |
| Nível da bateria e carga | funciona |
| Sono leve na bateria com a tela apagada; o BOOT acorda | funciona |
| Desligar | pelos Ajustes. Na bateria a trava cai; no USB o chip dorme até o BOOT ser apertado. |
| Configurar o Wi-Fi, atualizações pelo Wi-Fi | funciona |
| Volta atrás de uma atualização com defeito, modo seguro de plugin | a confirmar nesta placa (testado na placa de referência) |
| Gestos de movimento (chacoalhar, pegar, virar para baixo) | **não**: a placa não tem sensor de movimento, e o core esconde as funções que precisam dele. |
| Atalhos PLUS e PWR | **não**: a placa não os tem; as mesmas ações estão no toque |
| microSD | o core não usa |
