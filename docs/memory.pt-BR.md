# Memória

[English](memory.md) · **Português**

O gadget tem duas memórias, e o lugar de cada coisa decide o quanto ele é fluido e o quanto cabe nele.

| | RAM interna | PSRAM |
|---|---|---|
| Tamanho | 512 KiB, dos quais sobram uns 340 quando o firmware começa | 8 MiB |
| Velocidade | a mais rápida | mais lenta, ajudada por um cache |
| Enquanto a flash é gravada | funciona | fica cortada |
| Para | o que está sendo desenhado, o que o hardware lê sozinho, o Wi-Fi | todo o resto |

## As regras

Tudo o que é novo no núcleo segue estas regras. Um plugin já segue: o código, os dados e a tarefa dele ficam na PSRAM.

1. **RAM interna só com motivo**: a faixa que está sendo desenhada, os buffers que vão para a tela e para o som, os do próprio
   Wi-Fi e as pilhas das tarefas do sistema. Estado grande do núcleo leva `PK_SLOW_RAM`; um buffer grande é pedido com
   `pk_port_big()` ou `MALLOC_CAP_SPIRAM`.
2. **Tarefa nova tem a pilha na PSRAM**: `xTaskCreatePinnedToCoreWithCaps(..., MALLOC_CAP_SPIRAM)`.
3. **Quem grava na flash usa `flash_do()`** (`bench/ui/main/flash.h`). Uma gravação corta a PSRAM por um momento, e uma tarefa
   com a pilha lá travaria. Uma tarefa pequena, com pilha interna, grava por todas.
4. **O que só é preciso às vezes só é ocupado nessa hora**: o pequeno servidor de nomes da configuração do Wi-Fi, por exemplo.

5. **O que não muda é calculado uma vez**, e não a cada quadro. Uma tela é desenhada uma vez por faixa, até dez vezes por quadro:
   o que vem do aparelho fica guardado até o número dele mudar, onde cada linha de um texto começa também (`lay`), e uma linha fora da
   faixa é pulada (`pk_shows`). As dez últimas conversas do Assistente não faziam nada disso até a 0.3.27 e consultavam 285 mil letras
   por quadro; agora são 3 mil, com a mesma imagem. O `gadget/tests/render_ui.c` reprova uma tela que passe de 9 mil.

Duas verificações rodam em todo pull request: `tools/test_memory.py` acha uma pilha no lugar errado ou uma gravação fora do
`flash_do()`, e `tools/memory_budget.py` reprova quando o firmware ocupa mais de 107 KiB de RAM interna antes de começar
(eram 104,4 quando isto foi escrito). O que é ocupado durante o uso só aparece numa placa, com a ferramenta abaixo.

## A imagem em faixas

A tela é desenhada algumas linhas por vez na RAM interna, e cada faixa vai para o painel enquanto a próxima é desenhada. A imagem
é a mesma, na resolução total do painel. Uma faixa menor deixa mais RAM livre e demora mais, então cada placa tem a sua,
`BOARD_STRIP`, escolhida medindo (passando de uma página do Início para outra, 29/12/2026):

| Quadrada 240 × 240 | Livre | Um quadro | | Redonda 466 × 466 | Livre | Um quadro |
|---|---|---|---|---|---|---|
| 240 linhas (toda) | 137 KiB | 14,8 ms | | 70 linhas | 176 KiB | 25,6 ms |
| 80 | 213 | 15,9 | | 58 | 182 | 28,2 |
| **60** | **223** | **15,4** | | **48** | **190** | **25,5** |
| 48 | 229 | 16,4 | | 36 | 201 | 28,2 |
| 32 | 236 | 17,6 | | 24 | 212 | 30,4 |

Depois cada imagem ficou mais barata e a quantidade delas ganhou um limite (01/01/2027, com o dedo sempre em movimento, `sdkconfig.measure`). Os
pontos da mesma cor lado a lado são pintados de uma vez, dois pixels por vez, por um código que fica na RAM interna (`PK_HOT`); as
linhas são comparadas em cerca de metade dos passos; e não se desenham mais de 30 imagens por segundo (`FRAME_MS`). As imagens são as mesmas,
pixel por pixel.

| O tempo trabalhando enquanto se move | Antes | Depois | Imagens por segundo, antes | Depois |
|---|---|---|---|---|
| Quadrada, Início para os lados | 87% | 41% | 50 | 27 |
| Quadrada, Apps para cima e para baixo | 84% | 42% | 48 | 27 |
| Redonda, Início para os lados | 90% | 61% | 34 | 28 |
| Redonda, Apps para cima e para baixo | 91% | 71% | 33 | 28 |

Custa 1,5 KiB de RAM interna. Testado e deixado de fora: duas faixas, uma desenhada enquanto o outro núcleo envia a outra. Dava de 44 a 57
imagens por segundo e ocupava de 13 a 35 KiB a mais: economia vem antes de mais imagens. O que a bateria ganha não foi medido.

O painel redondo fica em 40 MHz: o fabricante permite no máximo 50, e o chip só faz 40 ou 80.

## O que rendeu

O mesmo caminho nas duas placas, com contas de verdade: Início, Ajustes, os apps, uma conversa com o assistente e a volta
(29/12/2026, versão de desenvolvimento com `sdkconfig.measure`; um KiB são 1024 bytes).

| | Quadrada, antes | depois | Redonda, antes | depois |
|---|---|---|---|---|
| Livre ao ficar pronto | 83 KiB | 227 KiB | 110 KiB | 196 KiB |
| Livre no fim do caminho | 70 KiB | 220 KiB | 98 KiB | 188 KiB |
| O menor que já houve | não medido | 217 KiB | não medido | 184 KiB |
| Maior pedaço num bloco só | 31 KiB | 148 KiB | 31 KiB | 114 KiB |
| Início de lado a lado | 14,8 ms, 29,1 por segundo | 15,6 ms, 29,4 | 26,4 ms, 20,0 | 27,3 ms, 19,7 |
| Apps para cima e para baixo | 17,2 ms, 26,9 | 17,9 ms, 26,9 | 28,9 ms, 18,2 | 29,0 ms, 19,2 |
| PSRAM livre | 6,6 MiB | 4,9 MiB | 6,6 MiB | 4,8 MiB |

Ou seja, a RAM interna livre cresceu umas três vezes na quadrada e duas na redonda, com a mesma velocidade. O código do firmware agora roda da
PSRAM, copiado para lá no começo, o que ocupa 1,7 MiB dela e paga o tempo que as faixas custam.

O que mais rendeu: a faixa; o Wi-Fi e a criptografia pedirem primeiro à PSRAM (`CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL`); as pilhas
das tarefas; e o código do sistema que não precisa estar na RAM interna. Cada opção está em `bench/ui/sdkconfig.defaults`.

Testado e descartado: `CONFIG_SPIRAM_TRY_ALLOCATE_WIFI_LWIP`, que faz o Wi-Fi reservar buffers fixos e deixou 19 KiB a menos.
Comprimir o que está na memória também não ajuda: para ser usado precisa ser descomprimido, e ocupa o espaço de novo. Serve para o que
espera na flash, como faz a [página de configuração](setup-page.pt-BR.md).

## Medir

```sh
cd bench/ui
idf.py -B build-measure -D SDKCONFIG=build-measure/sdkconfig \
  -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.measure" build flash
python ../tools/memory.py --port /dev/ttyACM0              # o caminho acima, cerca de um minuto
python ../tools/memory.py --port /dev/ttyACM0 --strips 80,60,48
```

No [console](debug.pt-BR.md#o-console), `mem` diz o que está livre agora e `mem all` soma o que cada passo do começo ocupou e quanto da
pilha de cada tarefa nunca foi usado. O `least` de uma linha `MEM` é a conta do próprio sistema, que soma o pior de cada região
em momentos diferentes e por isso diz menos do que já houve; o `MEM low`, numa versão de medição, é o de verdade.
