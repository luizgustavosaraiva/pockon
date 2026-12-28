# Simulador

[English](README.md) · **Português**

O gadget no seu computador, rodando **o núcleo real do firmware** (`gadget/src`: as telas, os apps, os sons, a ligação
com o serviço). Só muda a parte da placa: [`pksim.c`](pksim.c) é a porta do núcleo para o computador, como
`bench/ui/main` é a da Waveshare. É o mesmo jeito de outros SDKs de gadget: um núcleo portátil, uma porta por placa e
uma porta para o computador, para desenvolver e testar.

| Placa | Simulador |
|---|---|
| Tela (ST7789, SPI) | Uma página no navegador, os mesmos pixels em 2x ou no tamanho real |
| Toque | O mouse: clicar, segurar e arrastar |
| Botões | Os botões que a placa liga ao chip (BOOT; PLUS e PWR na Waveshare 1.54, segurar o PWR 2,5 s desliga) |
| Alto-falante | A página toca os sons do núcleo (clique uma vez na página para liberar o áudio) |
| Wi-Fi | A rede do computador, com um botão na página |
| Bateria | Um controle deslizante e uma caixa "carregando" |
| NVS (flash) | Arquivos na pasta de estado: pareamento e ajustes sobrevivem a reiniciar |
| HTTPS para o serviço | libcurl, para o serviço que você escolher |

O tamanho, o formato da tela e os botões vêm de [`boards/*/board.json`](../boards/), os mesmos arquivos das placas.

## Uso

Precisa de um compilador C, do Bun e dos cabeçalhos da libcurl, cJSON, libqrencode e libopus (Debian/Ubuntu:
`libcurl4-openssl-dev libcjson-dev libqrencode-dev libopus-dev`; Arch: `curl cjson qrencode opus`).

```sh
sim/build.sh                                         # compila sim/build/libpksim.so
bun sim/host.ts                                      # abra http://127.0.0.1:3399/
bun sim/host.ts --board spotpear-154-muma --server https://pockon.cubo.company
```

| Opção | Padrão |
|---|---|
| `--board` | `waveshare-154` (um `id` de um `board.json`) |
| `--server` | `http://127.0.0.1:3000`, o serviço rodando no seu computador ([docs do serviço](../docs/service.pt-BR.md)) |
| `--state` | `~/.pockon-sim/<placa>` |
| `--port` | `3399` |
| `--new` | com um `--state` vazio: um gadget fora da caixa, sem Wi-Fi salvo e com o idioma por escolher |
| `--headless` | sem página, só a API |

`PKSIM_VERSION=0.0.1 sim/build.sh` faz o gadget dizer que roda essa versão (para testar atualizações).

Rode um simulador por vez para cada placa: dois no mesmo `--state` dividiriam a chave de um gadget só.

## A API (para testes e scripts)

| Chamada | Faz |
|---|---|
| `GET /api/state` | Energia, brilho, volume, Wi-Fi, bateria, a ligação com o serviço (`cloud`) e os sons tocados |
| `GET /api/screen.png` | A tela agora |
| `POST /api/tap {x, y}` · `/api/swipe {x0, y0, x1, y1}` | Um dedo |
| `POST /api/button {name, ms?}` | `BOOT`, `PLUS` ou `PWR`, apertado por `ms` (40 por padrão) |
| `POST /api/open {screen}` | Abre uma tela pelo nome (`home`, `settings`, `cloud`, `wifi`, `timer`…) |
| `POST /api/wifi {on, internet}` · `/api/battery {percent, charging}` | O mundo em volta |
| `POST /api/advance {ms}` | Adianta o relógio do gadget (timers, o limite de 2 minutos do encontrar) |
| `POST /api/power-off` | Como segurar o PWR |
| `POST /api/mic` (PCM de 16 bits, mono, 24 kHz) | O que o microfone ouve na próxima conversa, no lugar do da página |
| `POST /api/hold {x, y, ms, x1?, y1?}` | Um dedo segurado, depois movido para `x1`, `y1` se vierem |
| `GET /api/voice.pcm` | O que o gadget falou por último, no mesmo formato |

## Teste

[`test.ts`](test.ts) roda o simulador contra o **serviço de verdade**, num banco criado para o teste, e passa por
cada passo que uma pessoa faz: fora da caixa o gadget pergunta o idioma; ele se registra, mostra um código, o painel liga ele, encontra, e ele para por um
toque, um botão, o Parar do painel e o limite de 2 minutos; sem Wi-Fi a tela diz por quê; ele atualiza a partir de uma release falsa do GitHub,
recusa um arquivo cujo hash não confere e volta sozinho de uma versão que não liga
([atualizações](../docs/updates.pt-BR.md)); removido da conta, ele fica sem dono na hora. O CI roda em todo push.

```sh
sim/build.sh && bun sim/test.ts [--board spotpear-154-muma]
```

Precisa de um Postgres, como os testes do serviço (`TEST_DATABASE_URL`, por padrão o local das
[docs do serviço](../docs/service.pt-BR.md)). Os prints vão para `sim/out/<placa>/`.

## Reiniciar e atualizar

Reiniciar é um processo novo, como na placa: o `host.ts` acompanha o processo do gadget e sobe ele de novo quando
ele pede (depois de uma atualização). A versão nova é um arquivo na pasta de estado, e o `pksim.c` faz o papel do
bootloader: uma imagem nova começa em teste, e uma que reinicia antes de se confirmar, ou que começa com
`PKSIM-BROKEN`, é trocada pela anterior.

## O que ele não cobre

Os drivers (tela, controlador de toque, codec), o sono, o consumo e o tempo real. Isso se testa na placa
([`bench/`](../bench/)).
