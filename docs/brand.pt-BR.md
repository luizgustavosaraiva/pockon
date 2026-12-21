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

## Tela e som de ligar

Quando o gadget liga, o logo acende numa tela preta: primeiro o P branco, depois os três pontos do sinal, um de cada
vez, do mais perto do P para fora (amarelo, laranja, vermelho). Cada ponto toca um tom quando acende: "tum, dan,
dan", o último mais agudo. Esses três tons são o som do Pockon ligando.

- Os três tons são curtos, e o terceiro é mais agudo que o segundo.
- A sequência não pode atrasar o boot: ela toca enquanto o core inicia, nunca na frente dele.
- As notas e o tempo vão ser fixados quando a tela de boot for feita; até lá, esta é a referência.

## Imagens

| Imagem | Arquivo | Tamanho | Onde aparece |
|---|---|---|---|
| Logo | `assets/brand/logo.svg`, `logo-512.png` | quadrado, 1024 para exportar | README, avatar, favicon, loja de plugins |
| Capa (prévia social) | `assets/brand/social-preview.png` | 1280 × 640 | o cartão quando alguém compartilha o link do repositório (Settings → Social preview) |
| Imagem principal do README | `assets/brand/hero.png` | 1600 × 600 | topo do README |

Deixe o conteúdo importante da capa dentro dos 1200 × 600 centrais: alguns sites cortam as bordas.

### Prompts

Os prompts estão em inglês na [versão em inglês desta página](brand.md#prompts), porque os geradores de imagem
seguem melhor o inglês. Gere várias, escolha uma e depois redesenhe o logo em vetor (SVG): a imagem gerada é um ponto
de partida, não o logo final.
