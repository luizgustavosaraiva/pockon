# Waveshare ESP32-S3-Touch-AMOLED-1.75C

[English](README.md) · **Português**

Uma placa com tela AMOLED redonda de 1,75" numa caixinha de alumínio. Tem toque, alto-falante, dois microfones e
sensor de movimento. Um chip de energia AXP2101 carrega a bateria, mede a carga e cuida da tecla PWR.

| | |
|---|---|
| Id de build | `waveshare-amoled-175c` |
| Estado | experimental |
| Especificação para máquinas | [`board.json`](board.json) |
| Foto | [foto do produto](https://github.com/waveshareteam/ESP32-S3-Touch-AMOLED-1.75C/raw/main/docs/images/esp32-s3-touch-amoled-1.75c.jpg) |

## Especificações

| Peça | Valor |
|---|---|
| Chip | ESP32-S3R8, 8 MB de PSRAM, 32 MB de flash |
| Tela | AMOLED redonda de 1,75", 466 × 466, CO5300 em QSPI (40 MHz), brilho pelo comando 0x51 |
| Toque | CST9217 no I2C compartilhado (endereço 0x5A), INT no GPIO 11, reset no GPIO 2 |
| Áudio | ES8311 no alto-falante (amplificador no GPIO 46), ES7210 com 2 microfones |
| Movimento | QMI8658 (ainda não usado) |
| Energia | AXP2101 em 0x34: carregador, medidor de carga e a tecla PWR; conector MX1.25 da bateria |

Pinos, links e datasheets estão no [`board.json`](board.json). Os comandos de partida da tela vêm do pacote oficial
da Waveshare, `waveshare/esp32_s3_touch_amoled_1_75c` 3.0.1.

## Botões

| Botão | O que faz |
|---|---|
| BOOT (GPIO 0) | vai para o Início |
| PWR (a tecla do AXP2101) | um toque volta; segurar 2,5 s desliga; um toque liga |

## Como a tela é usada hoje

O core desenha nos 466 × 466 do próprio painel, com o layout feito para o círculo e a densidade dele
([Responsivo](../../../docs/design-system.pt-BR.md#responsivo)). A imagem inteira só caberia na PSRAM, que é lenta,
então ela é desenhada em faixas de 70 linhas na memória interna: cada faixa sai enquanto a próxima é desenhada. Só
vão as linhas que mudaram, e delas só as colunas que têm ou tinham algo: o resto é preto, pixel de AMOLED apagado.

## Como gravar

Antes de gravar por cima do firmware de fábrica, guarde uma cópia inteira da flash só para você:
`esptool --chip esp32s3 read-flash 0 0x2000000 backup.bin`.

A primeira vez, pelo navegador: veja [Comece a usar](../../../docs/getting-started.pt-BR.md#1-grave-a-placa).

Para compilar, use o ESP-IDF v6.1.1 com o id de build e uma pasta de build só dela:

```sh
cd bench/ui
POCKON_BOARD=waveshare-amoled-175c idf.py -B build-amoled -D SDKCONFIG=build-amoled/sdkconfig build
idf.py -B build-amoled -p /dev/ttyACM0 flash
```

## O que funciona

| Recurso | Estado |
|---|---|
| Ligar, todas as telas do core, som, Wi-Fi | funciona (log e console de debug) |
| RAM interna livre ao ligar | 106 KB; uma tela nova em 19 a 34 ms, uma lista rolando a cerca de 31 ms por quadro |
| Apagar e acender a tela (a imagem inteira volta ao acender); um toque acende | funciona, testado na mão |
| Toque, BOOT, PWR, desligar e ligar | funciona, testado na mão |
| Nível da bateria e carga (medidor do AXP2101) | a confirmar com bateria |
| Gestos de movimento | ainda não |
| Alcance do Wi-Fi | parece menor que na 1.54, no uso; talvez pela caixa de alumínio. Não medido |
