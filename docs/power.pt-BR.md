# Economia de energia

[English](power.md) · **Português**

O que o Pockon faz para durar na bateria, a partir do que o Charm mediu e resolveu. Quem decide é o core
([`gadget/src/ui.c`](../gadget/src/ui.c), "saving power"). Cada placa aplica (`host->power`, um `pk_power_t`). As
mesmas regras rodam em todas as placas e no [simulador](../sim/).

## Ajustes

| Ajuste | Opções | Padrão |
|---|---|---|
| **Tela apaga**: o tempo da tela sem uso | 15 s, 30 s, 1, 2 ou 5 min, Nunca | 30 s |
| **Economia**: o chip cochila e o rádio economiza | ligada, desligada | ligada |
| **Desligamento**: desliga sozinho sem uso, só na bateria | 5, 15, 30 min, 1 h, Nunca | Nunca |

O **Desligamento** começa em **Nunca** porque um gadget desligado não é alcançado: nada do serviço chegaria. Ele
nunca desliga com o cronômetro, o temporizador ou o pomodoro rodando, tocando para ser encontrado ou atualizando.

## A tela

- 8 segundos antes do fim do tempo a tela **escurece** para um quarto do brilho, para a pessoa ver que vai apagar.
  Qualquer toque ou botão traz de volta.
- Depois ela **apaga**: sem luz, o painel dorme (guarda a imagem) e nada é desenhado nem enviado a ele.
- Com a tela apagada, o **primeiro** toque ou botão **só acende**. Mais nada acontece, então um gadget no bolso não
  aperta nada sozinho. Na Waveshare quadrada, que não tem interrupção do toque, quem acende são os botões.
- Numa placa que lê o toque no escuro (a redonda), só um **toque curto** acende: encostar e soltar em até 0,6 s, sem
  deslizar. O que fica no vidro ou desliza nele é um bolso ou uma mão, e não acende nada.
- Com a tela acesa, um dedo parado no lugar conta como uso por 10 segundos; depois o tempo da tela corre. Antes da
  0.3.3 qualquer contato segurava a tela acesa enquanto durasse, então um bolso podia mantê-la ligada.
- **Fica acesa** enquanto toca para ser encontrado, enquanto baixa uma atualização, enquanto o temporizador toca e
  enquanto o código de pareamento ou o QR do Wi-Fi está na tela, durante uma [conversa](voice.pt-BR.md).
- **Também fica acesa enquanto o que ela mostra continua** (decisão 150): o Assistente ou a tela do trabalho enquanto ele trabalha, o
  cronômetro, o timer e o pomodoro enquanto correm, e um plugin que diz que alguém trabalha ali (`busy`). No máximo 30 minutos depois
  do último toque, e apagar com a mão sempre funciona. Qualquer outra tela, os Ajustes também, apaga no tempo dela.

## Alcançável cochilando

Esse é o ponto principal: com a tela apagada e o chip cochilando, a ligação com o serviço continua aberta. O que
chegar (encontrar o gadget, uma atualização, e depois aprovações, avisos e lembretes) acorda o chip, o core chama
`pk_ui_wake` e a tela acende com a novidade. O teste do simulador confere: apagado e cochilando, um pedido de
encontrar acende a tela e toca em menos de 2 segundos.

| Estado | Chip | Rádio |
|---|---|---|
| Tela acesa | 80 MHz entre quadros, 240 MHz para desenhar e tocar | dorme entre os beacons (`PK_RADIO_SAVE`) |
| Tela apagada, na bateria, Economia ligada | cochila (light sleep), um botão acorda | acorda a cada poucos beacons, cerca de 300 ms (`PK_RADIO_DEEP`) |
| Tela apagada, no cabo | não cochila | `PK_RADIO_SAVE` |
| Tocando, baixando ou conversando | não cochila | sem economia (`PK_RADIO_AWAKE`) |
| Economia desligada | nunca cochila | sem economia |

## Para onde vai a bateria

O gadget anota o que fez enquanto a bateria caía ([`drain.c`](../gadget/src/drain.c)): a cada 5%, quanto tempo a tela
ficou acesa e apagada, quanto tempo o chip pôde cochilar e quanto dormiu de verdade, o que acendeu a tela (toque, botão ou
novidade) e quantos contatos ele ignorou. O registro começa quando o cabo está fora há 30 segundos, sobrevive a um
reinício e fica até o cabo sair de novo. Ele aparece no log ao ligar, e com `battery` no [console de debug](debug.pt-BR.md):

```
UI battery 55% to 50%: lit 412 s, dark 380 s, dozing 380 s, asleep 341 s; lit by touch 9, button 1, news 0; 23 contacts ignored; 0 restarts
```

(Os números são um exemplo.) Muito tempo acesa aponta para a tela; cochilando bem mais do que dormindo, para algo que
fica acordando o chip. O gadget não tem sensor de corrente, então não sabe dizer miliamperes.

## Na Waveshare

[`bench/ui/main/main.c`](../bench/ui/main/main.c), "saving power":

- `CONFIG_PM_ENABLE` e tickless idle; `esp_pm_configure` de 80 a 240 MHz com light sleep. Uma trava mantém o chip
  acordado e só é solta para cochilar; outra segura 240 MHz só para desenhar e tocar sons.
- Os pinos que não podem mudar no sono (trava da bateria, painel, luz de fundo, amplificador, I2C, reset do toque,
  botões, carregador) ficam presos com `gpio_sleep_sel_dis`; os botões acordam o chip.
- O Wi-Fi entra na rede com `listen_interval = 3`, usado pela economia máxima. O relógio lento é o oscilador interno
  de 8 MHz/256, que desvia menos que o RC de 150 kHz, para o rádio acordar no beacon certo.
- O codec e o amplificador desligam 3 segundos depois do último som, o que também solta a trava do I2S que prendia
  o processador a 240 MHz.
- Com a tela apagada o laço principal lê os botões a cada 50 ms e chama o core uma vez por segundo.
- Com o USB de um computador ligado o chip nunca cochila (`CONFIG_USJ_NO_AUTO_LS_ON_CONNECTION`), para o console
  continuar funcionando.

## Testes

- `gadget/tests/render_ui.c`: escurece aos 22 s e apaga aos 30 s, o primeiro aperto só acende, encontrar acende a tela
  com o rádio acordado, no cabo não cochila nem desliga sozinho, desliga depois de 5 min na bateria e nunca com um
  relógio rodando; um contato parado ou deslizando na tela apagada não acende nada, e o registro da bateria soma certo.
- `bun sim/test.ts`: o mesmo pelo core de verdade no simulador, com o serviço: apagado e cochilando, o pedido de
  encontrar do painel acende a tela em menos de 2 segundos.
- Na placa: o log mostra cada mudança (`UI power: screen off, dozing, radio deep`). Os números de bateria vão para os
  [benchmarks](benchmarks.pt-BR.md) quando medidos.

## Medido na Waveshare

| | v0.1.1 | com a economia |
|---|---|---|
| RAM interna livre no início | 76.435 bytes | 81.287 bytes |
| RAM interna livre depois do Wi-Fi | 75.223 bytes | 79.923 bytes |
| Desenhar Ajustes / Início / Sobre | 4,6 / 1,2 / 2,6 ms | 4,8 / 1,3 / 2,6 ms (o mesmo, dentro da variação) |
| Escurece, depois apaga | nunca | 22 s e 30 s depois do último uso |

Desligar a CPU no light sleep (`CONFIG_PM_POWER_DOWN_CPU_IN_LIGHT_SLEEP`, cerca de 650 uA a menos cochilando) custa
13,5 KB de RAM interna com a restauração do cache. Tirar o código do Wi-Fi da RAM interna para a flash
(`CONFIG_ESP_WIFI_IRAM_OPT=n`, como no Charm) devolve mais do que isso. O primeiro quadro depois de ligar é mais lento
(6 ms em vez de 1,4 ms) enquanto o cache enche; todo quadro depois desenha tão rápido quanto antes.

Na 0.3.3 (23/12/2026), forçada a cochilar com o cabo ligado: a placa quadrada dormiu de verdade 44 de 48 segundos com a tela
apagada e o Wi-Fi conectado. O sono da redonda não foi medido. Com a ligação com o serviço aberta e a tela apagada sobram
78.951 bytes de RAM interna na quadrada e 107.543 na redonda.

Estes números são de antes de [a memória ser arrumada](memory.pt-BR.md#o-que-rendeu), na 0.3.24.
