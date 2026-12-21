# Placas

[English](README.md) · **Português**

Um **board** é a descrição de uma placa: pinos, tela, botões e sensores. O core é compilado uma vez para cada
placa, então cada placa tem o seu binário de firmware. O nome da placa fica gravado dentro do binário, e uma
atualização recusa um binário feito para outra placa.

O core não sabe em qual placa está rodando. Ele vê só o que a placa oferece: o tamanho e a densidade da tela, o
toque, quais botões existem, se há sensor de movimento. As fontes, a organização das telas e os alvos de toque (de
pelo menos 7 mm) saem desses números, sem nada ajustado à mão para cada placa.

## Organização das pastas

```
boards/
└── <fabricante>/
    └── <modelo>/
        ├── README.md         especificações, pinagem, documentos, onde comprar, como gravar, o que funciona
        ├── README.pt-BR.md   o mesmo em português
        └── board.json        a especificação para máquinas (schemas/board.schema.json)
```

- `<fabricante>` e `<modelo>` ficam em minúsculas, a partir do nome que o próprio fabricante dá ao produto.
- O `board.json` traz o **build id** (`id`): o nome curto que o build do core usa para a placa e grava no binário.
- O cabeçalho de pinos com que o core é compilado fica junto do código do core. Veja
  [Acrescentar uma placa](../docs/adding-a-board.pt-BR.md).

## Placas suportadas

| Fabricante | Modelo | Build id | Chip | Tela | Toque | Áudio | Sensor de movimento | Bateria | Situação |
|---|---|---|---|---|---|---|---|---|---|
| Waveshare | [ESP32-S3-LCD-1.54](waveshare/esp32-s3-lcd-1.54/README.pt-BR.md) (versão com toque) | `waveshare-154` | ESP32-S3, 16 MB de flash, 8 MB de PSRAM | 1,54" ST7789, 240 × 240, 8,66 px/mm | CST816 | saída ES8311 + NS4150B, entrada ES7210 com 2 microfones | QMI8658 | Li-ion 3,7 V, MX1.25 | suportada, **placa de referência** |
| Spotpear | [ESP32-S3-AI-1.54-MUMA](spotpear/esp32-s3-ai-1.54-muma/README.pt-BR.md) (versão com toque) | `spotpear-154-muma` | ESP32-S3, 16 MB de flash, 8 MB de PSRAM | 1,54" ST7789, 240 × 240, 8,66 px/mm | CST816 | ES8311 + NS4150B na saída e na entrada, com referência de eco | nenhum | Li-ion, não vem junto | suportada |
| Waveshare | [ESP32-S3-Touch-AMOLED-1.75C](waveshare/esp32-s3-touch-amoled-1.75c/README.pt-BR.md) | `waveshare-amoled-175c` | ESP32-S3R8, 32 MB de flash, 8 MB de PSRAM | AMOLED redonda de 1,75", CO5300, 466 × 466, 10,48 px/mm | CST9217 | ES8311 na saída, ES7210 com 2 microfones na entrada | QMI8658 | Li-ion 3,7 V, MX1.25, AXP2101 | experimental |

Situação:

| Situação | O que quer dizer |
|---|---|
| suportada (`supported`) | passa em toda a lista de testes no aparelho e recebe toda versão do core |
| experimental (`experimental`) | compila e liga; parte da lista ainda falha ou não foi feita |
| planejada (`planned`) | alguém está trabalhando nela; ainda não há binário |

## Diferenças que importam

| | Waveshare | Spotpear muma |
|---|---|---|
| Botões que o core lê | BOOT, PLUS, PWR | só o BOOT (o PWR corta a energia) |
| Desligar | segurar PWR por 3 s, ou os Ajustes | os Ajustes |
| Gestos de movimento | sim | não |
| Falar por cima do agente numa ligação | não (sem referência de eco) | sim |

## Acrescentar uma placa

Veja [Acrescentar uma placa](../docs/adding-a-board.pt-BR.md). Hoje o core precisa de um ESP32-S3 com 8 MB de PSRAM
e 16 MB de flash, tela de toque, alto-falante e microfone.
