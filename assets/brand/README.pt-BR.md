# Logo do Pockon

[English](README.md) · **Português**

Esta pasta é a fonte única do logo do Pockon. Tudo aqui é gerado a partir de uma grade de pixels no
[`build.py`](build.py), então o logo pode ser refeito exatamente igual, em qualquer tamanho.

![O símbolo na grade](grid-spec.png)

## A ideia

Um **P** branco desenhado em pixels, como uma letra na própria tela do gadget, com três quadradinhos saindo do canto
de cima à direita como um sinal: o gadget ligado (**on**), no seu bolso (**pock**et). Os pontos vão amarelo, laranja
e vermelho, do P para fora, e são também a tela de ligar: cada um acende com um tom (veja
[Marca](../../docs/brand.pt-BR.md#tela-e-som-de-ligar)).

## A grade

O símbolo tem **8 células de largura e 10 de altura**. As colunas vão de 0 a 7 da esquerda para a direita, e as
linhas de 0 a 9 de cima para baixo. `P` é a letra, `1`, `2`, `3` são os pontos, `.` é vazio:

```
     0 1 2 3 4 5 6 7
 0   . . . . 1 . . .
 1   . . . . . . 2 .
 2   P P P P P . . .
 3   P P P P P P . 3
 4   P P . . P P . .
 5   P P . . P P . .
 6   P P P P P P . .
 7   P P P P P . . .
 8   P P . . . . . .
 9   P P . . . . . .
```

Célula por célula:

| Parte | Células (coluna, linha) | Cor |
|---|---|---|
| Haste | colunas 0–1, linhas 2–9 | Papel `#F4F4F2` |
| Topo da barriga | colunas 2–4, linha 2; colunas 2–5, linha 3 | Papel |
| Lado direito da barriga | colunas 4–5, linhas 4–5 | Papel |
| Base da barriga | colunas 2–5, linha 6; colunas 2–4, linha 7 | Papel |
| O furo | colunas 2–3, linhas 4–5 | vazio |
| Ponto 1 | (4, 0) | Amarelo rally `#FFC20E` |
| Ponto 2 | (6, 1) | Laranja sinal `#FF5A1F` |
| Ponto 3 | (7, 3) | Vermelho sinal `#E5241B` |

O que faz ele ser lido como P: os dois cantos cortados da barriga, (5, 2) e (5, 7), arredondam a barriga como numa
fonte de pixels; o furo é um quadrado de 2 × 2; a haste tem 2 células de largura, a mesma das paredes da barriga. Os
pontos sobem em degraus de uma linha e duas colunas, depois duas linhas e uma coluna, então se afastam do P em curva,
como uma onda.

## Gerar os arquivos

```bash
python3 assets/brand/build.py     # precisa do rsvg-convert (librsvg)
```

| Saída | O que é |
|---|---|
| `logo-dark.svg` | logo principal, P branco, para fundo escuro |
| `logo-light.svg` | o P em Chumbo `#1A1B1E`, para fundo claro |
| `icon.svg` | P branco sobre um quadrado Chumbo: ícone de app, avatar, favicon |
| `png/<nome>-<tamanho>.png` | cada um dos três em 16, 32, 48, 64, 128, 180, 192, 256, 512 e 1024 px |
| `grid-spec.png` | a imagem do topo desta página |

Os SVGs principais usam uma unidade por célula numa tela de 12 × 12, então ampliam sem perda para qualquer múltiplo
de 12. Cada tamanho de PNG usa um número inteiro de pixels por célula e centraliza o símbolo em pixels inteiros:

| Tamanho | Pixels por célula | Símbolo | Margem (lados, cima/baixo) |
|---|---|---|---|
| 16 | 1 | 8 × 10 | 4, 3 |
| 32 | 2 | 16 × 20 | 8, 6 |
| 48 | 3 | 24 × 30 | 12, 9 |
| 64 | 5 | 40 × 50 | 12, 7 |
| 128 | 10 | 80 × 100 | 24, 14 |
| 180 | 14 | 112 × 140 | 34, 20 |
| 192 | 15 | 120 × 150 | 36, 21 |
| 256 | 20 | 160 × 200 | 48, 28 |
| 512 | 40 | 320 × 400 | 96, 56 |
| 1024 | 80 | 640 × 800 | 192, 112 |

## Banner e imagem de compartilhar

`python3 assets/brand/social.py` gera duas imagens com as mesmas peças (precisa de um compilador C, do
`rsvg-convert` e da fonte Inter):

| Arquivo | Tamanho | Onde |
|---|---|---|
| `png/banner.png` | 1600 x 400 | O topo do README |
| `png/social.png` | 1280 x 640 | A imagem que um link do repositório mostra em redes sociais e conversas. No GitHub: **Settings › General › Social preview › Edit › Upload an image** |

Elas usam a grade da logo, a fonte pixel do gadget no nome, a Inter na frase, a paleta e uma tela de verdade do
gadget, desenhada pelo núcleo do firmware (`gadget/tests/render_ui.c`). Gere de novo quando a logo, a paleta ou a
tela inicial mudar. As palavras ficam em `SENTENCE` e `ADDRESS` no script.

## Regras

1. **Nunca redesenhe o logo à mão nem com gerador de imagem.** Mude o `GRID` no `build.py` e rode.
2. **Só pixels inteiros.** Uma célula é sempre 1, 2, 3... pixels. Nunca amplie por 1,5 ou outra fração.
3. **Sem suavização.** Ao redimensionar um PNG, use vizinho mais próximo
   (`magick entrada.png -filter point -resize 400% saida.png`).
4. **Confira.** Um PNG certo tem só cores da paleta: `magick arquivo.png -format %k info:` mostra 5 ou menos.
5. **Mantenha a ordem e as cores dos pontos**: amarelo, laranja, vermelho, do P para fora.
6. **Deixe espaço**: pelo menos uma célula vazia em volta, e nunca sobre amarelo, laranja ou vermelho.
7. **Em fundo claro** use o `logo-light`; nunca ponha o P branco sobre branco.

## Criar um tamanho novo

Acrescente um par `(tamanho da tela, pixels por célula)` em `SIZES` no `build.py`. Escolha o maior número inteiro de
pixels por célula em que as 10 linhas ocupam cerca de 80% da altura (`tamanho × 0,8 / 10`, arredondado para baixo, ou um número mais redondo logo abaixo), e
rode o script.
