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

A tela é desenhada algumas linhas por vez na RAM interna, pelo mesmo código em todas as placas, na resolução total do painel. Os dois
núcleos dividem o trabalho: um desenha uma faixa enquanto o outro compara a faixa anterior com o que está no painel e envia só as
linhas que mudaram. Quando o envio é a metade mais lenta, o núcleo que desenha faz parte da comparação. Por isso são duas faixas,
de `BOARD_STRIP` linhas cada. Uma faixa menor deixa mais RAM livre e demora mais (01/01/2027, com o dedo sempre em movimento,
`sdkconfig.measure`):

| | Livre | Início para os lados | Apps para cima e para baixo |
|---|---|---|---|
| Quadrada, antes: uma faixa de 60, um núcleo | 222 KiB | 16,8 ms, 49,5 por segundo | 17,1 ms, 47,5 |
| Quadrada, duas de 60 | 188 | 11,8 ms, 55,4 | não lido |
| **Quadrada, duas de 40** | **207** | **12,4 ms, 57,5** | **14,0 ms, 50,9** |
| Quadrada, duas de 32 | 215 | 14,0 ms, 55,9 | 15,0 ms, 50,9 |
| Redonda, antes: uma faixa de 48, um núcleo | 198 KiB | 26,2 ms, 33,5 por segundo | 27,1 ms, 32,6 |
| Redonda, duas de 48 | 147 | 14,1 ms, 55,7 | 18,6 ms, 45,8 |
| **Redonda, duas de 40** | **163** | **15,7 ms, 52,6** | **19,5 ms, 43,8** |
| Redonda, duas de 24 | 191 | 21,4 ms, 40,4 | 21,4 ms, 40,5 |

O que rendeu o resto: os pontos da mesma cor lado a lado são pintados de uma vez, dois pixels por vez, e o código que os pinta fica na
RAM interna (`PK_HOT`). As imagens são as mesmas de antes, pixel por pixel.

Na placa redonda o painel agora é o limite quando tudo se move: uma imagem inteira leva 11 ms para ser enviada a 40 MHz. O fabricante
permite um ciclo de no mínimo 20 ns, 50 MHz, e o chip só faz 40 ou 80: fica em 40.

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
