# Marca

[English](brand.md) · **Português**

A cara do Pockon: no repositório, nas telas do próprio gadget, nas lojas de plugins e em tudo o que a comunidade
fizer para ele.

## Cores

| Nome | Hex | Uso |
|---|---|---|
| Chumbo | `#1A1B1E` | fundos: o corpo do gadget, banners, o fundo padrão da tela |
| Grafite | `#2A2C31` | superfícies em destaque: cartões, blocos, painéis sobre o Chumbo |
| Amarelo rally | `#FFC20E` | a cor da marca: o símbolo do logo, a ação principal, a única coisa para olhar |
| Prata | `#C3C7CC` | acabamentos: bordas, divisórias, texto secundário, detalhes de metal |
| Laranja sinal | `#FF5A1F` | destaques e texto de realce: links, itens selecionados, rótulos curtos |
| Vermelho sinal | `#E5241B` | elementos, não texto: pontos de estado, gravação, erros, formas pequenas |
| Papel | `#F4F4F2` | texto corrido sobre o escuro, e o fundo claro quando precisar de um |

Contraste, medido com a fórmula do WCAG:

| Cor | sobre Chumbo | sobre Grafite | Texto permitido |
|---|---|---|---|
| Papel | 15,6:1 | 12,7:1 | qualquer tamanho |
| Amarelo rally | 10,6:1 | 8,6:1 | qualquer tamanho (e Chumbo sobre amarelo, 10,6:1, para botões) |
| Prata | 10,1:1 | 8,2:1 | qualquer tamanho |
| Laranja sinal | 5,5:1 | 4,5:1 | qualquer tamanho sobre Chumbo, grande ou em negrito sobre Grafite |
| Vermelho sinal | 3,8:1 | 3,1:1 | só texto grande: use em formas e estados |

Regras:

- Uma coisa amarela por tela ou imagem. O amarelo é o foco, não enfeite.
- Laranja e vermelho complementam, nunca disputam com o amarelo: partes pequenas, realces, estados.
- Prata só para detalhe: linhas, bordas, o ar de metal. Nunca áreas grandes e chapadas.
- Sem degradê no logo. Cores sólidas e foscas, como metal pintado e alumínio anodizado.

## Logo

![O símbolo do Pockon na grade de pixels](../assets/brand/grid-spec.png)

Um P branco de pixels com três pontos de sinal saindo do canto: a tela do gadget, ligada (**on**), no seu bolso
(**pock**et). Ele é desenhado numa grade de 8 × 10 células, e todo arquivo sai dessa grade pelo
[`assets/brand/build.py`](../assets/brand/build.py).

| Arquivo | Uso |
|---|---|
| `assets/brand/logo-dark.svg` | o logo principal, sobre fundo escuro |
| `assets/brand/logo-light.svg` | sobre fundo claro (a letra em Chumbo) |
| `assets/brand/icon.svg` | ícone de app, avatar, favicon (sobre Chumbo) |
| `assets/brand/png/<nome>-<tamanho>.png` | 16, 32, 48, 64, 128, 180, 192, 256, 512 e 1024 px |

Regras de pixel perfeito:

- Uma célula é sempre um número inteiro de pixels. Amplie só por números inteiros (×2, ×3, ...), nunca por 1,5.
- Sem suavização: redimensione com "vizinho mais próximo". Todo PNG exportado tem só as cores da paleta
  (`magick arquivo.png -format %k info:` dá 5 ou menos).
- Nunca redesenhe o símbolo: mude o `GRID` no `build.py` e rode de novo.
- Os pontos vão sempre amarelo, laranja e vermelho, do P para fora. Deixe pelo menos uma célula de espaço vazio em
  volta.

## Tela e som de ligar

Quando o gadget liga, o logo acende numa tela preta: primeiro o P branco, depois os três pontos do sinal, um de cada
vez, do mais perto do P para fora (amarelo, laranja, vermelho). Cada ponto toca um tom quando acende: "tum, dan,
dan", o último mais agudo. Esses três tons são o som do Pockon ligando.

- Os três tons são curtos, e o terceiro é mais agudo que o segundo.
- A sequência não pode atrasar o boot: ela toca enquanto o core inicia, nunca na frente dele.
- Os tons são Sol4, Dó5 e Sol5, com 250 ms entre eles; o código está em [`gadget/src/boot.c`](../gadget/src/boot.c).

Desligar é a mesma tela ao contrário: os pontos apagam de fora para dentro (vermelho, laranja, amarelo) com os tons
descendo ("dan" agudo, "dan", "tum"), depois o P apaga de baixo para cima e a tela escurece.

## Imagens

| Imagem | Arquivo | Tamanho | Onde aparece |
|---|---|---|---|
| Logo | veja [Logo](#logo) | 16 a 1024 | README, avatar, favicon, loja de plugins |
| Capa (prévia social) | `assets/brand/social-preview.png` | 1280 × 640 | o cartão quando alguém compartilha o link do repositório (Settings → Social preview) |
| Imagem principal do README | `assets/brand/hero.png` | 1600 × 600 | topo do README |

Deixe o conteúdo importante da capa dentro dos 1200 × 600 centrais: alguns sites cortam as bordas.

### Prompts

Os prompts estão em inglês na [versão em inglês desta página](brand.md#prompts), porque os geradores de imagem
seguem melhor o inglês. Gere várias e escolha uma. Nunca deixe o gerador desenhar o
logo: coloque por cima os arquivos de verdade de `assets/brand/`.
