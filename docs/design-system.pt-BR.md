# Design system

[English](design-system.md) · **Português**

As telas do Pockon têm uma cara própria, desenhada em pixel art como o logo. Esta página registra como essa cara é
feita, para ninguém precisar adivinhar de novo: as regras, as fontes e como acrescentar um ícone, um componente ou
uma tela. Versão 1, aprovada em 21/12/2026, para a tela de 240 × 240 (1,54", 8,66 px por mm).
No mesmo dia foram aprovadas as telas redondas de 466 × 466 (AMOLED de 1,75", 10,48 px por mm) e as
[regras de responsividade](#responsivo), já com o gadget na mão.

![Todas as telas de referência](../design/preview/board-screens.png)

## Onde fica

Tudo sai de poucos arquivos Python em [`design/`](../design). O firmware vai ler as mesmas fontes, então uma tela da
prévia é a tela do gadget, pixel por pixel.

| Arquivo | O que guarda |
|---|---|
| [`tokens.py`](../design/tokens.py) | cores, o ponto de 3 px, os espaçamentos, o toque mínimo de 61 px, os degraus dos cantos |
| [`pixfont.py`](../design/pixfont.py) | a Pockon Pixel, fonte de 5 × 7: maiúsculas, números, pontuação e acentos do português |
| [`icons.py`](../design/icons.py) | 60 ícones do sistema (9 × 9) e 9 de apps (16 × 16), e o logo como ícone do Assistente |
| [`draw.py`](../design/draw.py) | as funções de desenho: grades de pixel, texto pixel, cantos em degrau, texto em Inter |
| [`build.py`](../design/build.py) | os componentes, as telas de referência e as folhas |
| [`layout.py`](../design/layout.py) | como a tela se adapta à placa: densidade, toque, a largura livre dentro do círculo ([Responsivo](#responsivo)) |
| [`round.py`](../design/round.py) | as telas de referência num painel redondo, com os mesmos componentes |
| [`chat.py`](../design/chat.py), [`bots.py`](../design/bots.py) | as telas do plugin do agentes.chat nas duas placas, com os agentes desenhados pelo código do próprio plugin |
| [`firmware.py`](../design/firmware.py) | todas as telas como o próprio firmware desenha, nos dois formatos ([abaixo](#o-que-o-firmware-desenha)) |
| [`artifact.py`](../design/artifact.py) | mantém a página no claude.ai como cópia desta pasta: os textos dela ficam em `design/artifact/`, e o CI falha quando um desenho muda e a página fica para trás |
| [`pages/round/`](../design/pages/round) | a página em que as telas redondas foram aprovadas |
| [`gestures.py`](../design/gestures.py) | o acesso rápido e os gestos das bordas, nos dois formatos |
| [`web.py`](../design/web.py) + [`setup.template.html`](../design/setup.template.html) | a página de configuração que o gadget serve ([página de configuração](setup-page.pt-BR.md)) |

Gerar: `python3 design/build.py` (precisa de `rsvg-convert` e ImageMagick) grava cada tela em `design/out/` no
tamanho real e em 2× (cada pixel dobrado, nunca suavizado), e as folhas. `python3 design/web.py` grava
`gadget/web/setup.html`. [`design/export/`](../design/export) guarda cada ícone, tela e folha em SVG (um quadrado
por pixel, então abre editável no Figma, Penpot ou Paper) e uma folha única de ícones; é gerado, nunca editado.
As imagens em [`design/preview/`](../design/preview) são cópias guardadas para esta
documentação.

## As regras

1. **Pixel de verdade.** Ícones, a fonte pixel, cantos e barras ficam numa grade de pontos de 3 px. Cada ponto é um
   bloco inteiro de pixels: só se amplia por números inteiros, nunca se suaviza.
2. **Escuro, com uma cor só para olhar.** O fundo é Preto. Amarelo é a única ação principal da tela, e o "ligado".
   Laranja marca contagem, seleção, "procurando" e o modo foco. Vermelho é gravando, erro e a ação destrutiva, como
   forma: texto vermelho só a partir de 19 px semibold.
3. **Grande para o dedo.** Nenhum toque menor que 7 mm, 61 px. Por isso a grade de apps tem 4 por página (2 × 2) e
   as listas mostram 3 linhas por vez, com barra de rolagem.
4. **Pouco texto.** Um título, uma frase, os botões. Texto corrido em Inter; títulos, rótulos e números na Pockon
   Pixel.
5. **Tudo na tela.** Quando algo falha, a tela diz o que houve e como resolver.

## Cores

| Token | Hex | Uso | Contraste no Preto |
|---|---|---|---|
| `black` | `#000000` | fundo de todas as telas: no AMOLED esse pixel fica apagado e não gasta nada ([decisão #41](decisions.pt-BR.md)) | |
| `lead` | `#1A1B1E` | o escuro da marca: texto sobre o amarelo, o botão do interruptor, módulos do QR | |
| `graphite` | `#2A2C31` | superfícies: blocos de app, linhas, cartões, botão secundário | |
| `raised` | `#3A3D44` | pressionado, trilho do interruptor e das barras, toast | |
| `dim` | `#858A93` | ícone desligado, texto desativado, dicas | 6,1:1 (4,0:1 no grafite) |
| `silver` | `#C3C7CC` | texto secundário e valores | 12,4:1 |
| `paper` | `#F4F4F2` | texto e ícones | 19,1:1 |
| `yellow` | `#FFC20E` | a ação principal, o "ligado", o foco; texto Chumbo sobre ele a 10,6:1 | |
| `orange` | `#FF5A1F` | contagem, seleção, procurando, modo foco | 6,7:1 |
| `red` | `#E5241B` | gravando, erro, destrutivo; texto Papel sobre ele a 4,1:1, então 19 px semibold ou maior | |

![Cores](../design/preview/sheet-colors.png)

## Tipografia

- **Pockon Pixel**, 5 × 7 pontos, a mesma ideia de grade das células do logo. Sempre maiúsculas. Desenhada com um
  número inteiro de pixels por ponto: 2 para rótulos e títulos, 4 para valores, 5 a 7 para números grandes (relógio,
  cronômetro). O zero não tem risco, para os relógios ficarem limpos. Os acentos ficam duas linhas acima da
  maiúscula; o Ç ganha uma linha embaixo.
- **Inter** (OFL) para o que se lê: linhas 17/600, botões 18/650, títulos de aviso 19/650, texto 15/500, legendas 14.

![Tipografia](../design/preview/sheet-type.png)

## Ícones

Pixel art, como o logo, escrita como linhas de caracteres em `icons.py`: `.` é vazio, `#` pega a cor do ícone, e as
letras escolhem um token (`d` dim, `s` prata, `y` amarelo, `o` laranja, `r` vermelho, `k` chumbo, `g` grafite).

- **Ícones do sistema:** 9 × 9 pontos, desenhados a 2 px na barra de status e 3 px em linhas e botões.
- **Ícones de app:** 16 × 16 pontos a 3 px, ou seja, 48 px na grade inicial. No máximo uma ou duas cores de destaque.
- **O Assistente** usa o próprio logo, na grade de 8 × 10, a 4 px.
- **Os estados usam o mesmo desenho:** ligado e conectado em papel; ligado sem conexão com as ondas apagadas e um
  ponto laranja; desligado apagado e com um risco. Wi-Fi e Bluetooth seguem isso.
- **Nada de contagem dentro do ícone.** A contagem é o selo laranja do bloco, fora do desenho (o sino não tem ponto).

Como acrescentar um: desenhe primeiro em papel quadriculado, escreva as linhas em `icons.py`, rode `build.py` e olhe
`design/out/sheet-icons.png` em 1× e 2×. Centralizado, um ponto de folga nas bordas e linhas de um ponto de
espessura. O script recusa ícone que não seja quadrado.

![Ícones](../design/preview/sheet-icons.png)

## Componentes

![Componentes](../design/preview/sheet-components.png)

| Componente | Medidas | Regra |
|---|---|---|
| Botão | 61 px de altura, cantos em degrau de 6 px | primário amarelo (um por tela), secundário grafite, destrutivo vermelho, desativado grafite com texto dim |
| Botão de ícone | 61 × 61 ou maior | ícone de 9 × 9 a 3 px |
| Menos e mais | botões de ícone | um toque é um passo; segurando, repete e acelera. O timer vai de 1 em 1, depois 5, depois 10 |
| Linha de lista | 216 × 62 | ícone, rótulo, valor em prata, e `>` quando abre outra tela; ou um interruptor |
| Interruptor | 44 × 24 dentro da linha | ligado: trilho amarelo, botão Chumbo à direita |
| Barra em segmentos | 9 a 12 px | nível (brilho, volume) em amarelo, progresso (pomodoro) em laranja, uso colorido pelo quanto está cheio |
| Barra de rolagem | 3 px na margem direita | aparece sempre que a lista tem mais do que cabe; o polegar é o trecho na tela |
| Bloco de app | 108 × 92 | ícone de 48 px e o nome |
| Barra de status | 24 px, só no Início | hora em pixel, depois bateria, Wi-Fi e Bluetooth |
| Barra de título | 40 px | voltar à esquerda, título pixel no meio, uma ação à direita |
| Pontos de página | 6 × 6 | só no Início, e são dois: Início e apps |
| Toast | 216 × 52 em raised | ícone amarelo e uma frase; some sozinho |
| QR Code | módulos de 4 px sobre papel | zona livre de 2 módulos |

Os cantos são em degrau de pixel, não arredondados: 3 px (selo, interruptor, toast) ou 6 px (o resto).

## Telas

Início (relógio), os apps nos três estilos e a tela que escolhe um, Ajustes (duas posições de rolagem), Wi-Fi,
Conectar por QR, uma rede salva, Brilho, Volume,
Cronômetro, Timer, Pomodoro, Aviso, Aprovação, Ouvindo, Desligar, Toast, Versão nova, Atualizando, Limites da IA,
Tela apaga e Desligamento.

- **Escolher um tempo** (Tela apaga, Desligamento): o layout do Brilho, o tempo em fonte de pixel, um segmento por
  opção, menos e mais. Veja [Economia de energia](power.pt-BR.md).
- **Idioma** (aprovado em 31/12/2026): uma linha por idioma, cada um com o próprio nome, e o visto no que está em uso.
  Três cabem inteiros; com mais, rola como as outras listas. Na primeira vez que liga não há título nem visto: um globo
  amarelo diz o que é, sem ninguém precisar ler.

- **O teclado** (telas redondas, [`keyboard.py`](../design/keyboard.py), aprovado em 25/12/2026): quatro fileiras com a largura do vidro
  na altura delas. Uma tecla tem pelo menos 3,5 mm, menos que um dedo, então o teclado inteiro é um alvo só: a tecla sob o dedo aparece
  grande em amarelo acima dele, deslizar corrige e soltar digita. O OK fica amarelo quando o que foi digitado basta.
- **Navegação:** deslizar para os lados passa entre o Início e os apps; tocar abre; `<` ou deslizar para a
  direita volta. No máximo uma ação amarela por tela. Os gestos das bordas, em todas as telas e placas:

  | Arrastar | O que faz |
  |---|---|
  | da borda de baixo para cima | vai para os apps |
  | da borda de cima para baixo | abre o acesso rápido |
  | da borda de baixo para cima, no acesso rápido | fecha: volta para a tela em que ele foi aberto |

  A borda tem uns 2,8 mm (a do círculo, na tela redonda); um arrasto que começa mais para dentro rola a lista como
  antes. O Início e o acesso rápido não têm lista: neles esses arrastos começam em qualquer lugar.
- **As telas andam com o dedo, em profundidade.** A tela que sai vai para o fundo: diminui e escurece até sumir, e a
  outra vem por cima. O acesso rápido desce, os apps sobem, voltar puxa a tela para a direita enquanto a anterior volta
  para a frente, e o Início e os apps passam lado a lado. Não há linha entre duas telas: a borda é suave. Ao soltar, o
  movimento termina sozinho em até 0,2 s; voltar o dedo antes de soltar desiste. A tela só muda ao soltar. Um toque
  ainda abre na hora, sem animação.
- **O tracinho embaixo** (36 × 3, cinza) diz "me arraste para cima". Fica em toda tela em que isso funciona, e não
  aparece no Início, numa aprovação nem num timer tocando. Uma lista some aos poucos logo acima dele, nunca
  por baixo.
- **O toque vai além do desenho.** Um dedo ao lado ou abaixo de um botão, até 24 px fora (2,8 mm), aperta o botão: no
  canto do vidro é ali que ele cai. Acima de um botão o alcance é de 6 px, pois ali está o texto dele. O dedo pode rolar
  12 px numa lista, 18 num botão e 28 no − e no +, e ainda é um toque.
- **O PWR volta**, e no Início apaga a tela.
- **O bloqueio** aparece sempre que a tela acende de novo: a hora, a data e o que está rodando. Um toque ali não faz
  nada; arrastar para cima (ou BOOT ou PLUS numa placa que tem os dois) volta para onde a pessoa estava. Um aviso ou uma
  aprovação abre por cima. O PWR apaga a tela de novo.
- **A pessoa escolhe como os apps aparecem**, em Ajustes › Apps. Muda na hora e fica guardado. Nenhum estilo tem páginas
  para contar, então cabe qualquer quantidade de apps; um plugin é um app só, e o que ele traz fica dentro.

  | Estilo | Como funciona | Padrão em |
  |---|---|---|
  | Infinito | uma colmeia que se arrasta para qualquer lado, e os apps voltam a aparecer. O do meio é o maior e tem o nome; perto da borda eles diminuem e escurecem. Ao soltar, continuam um pouco e sempre param com um no meio | telas redondas |
  | Grade | duas colunas que rolam para baixo. Na tela redonda, uma linha diminui e escurece perto do topo e do pé | telas quadradas |
  | Lista | uma linha por app, com o ícone e o nome | |

  Em todos, a borda de baixo sobe para o Início e a da esquerda volta para ele.
- **Uma rede salva** tem dois botões: Conectar (amarelo) vai para ela agora e a deixa como a primeira dali em diante;
  Esquecer (vermelho). Enquanto conecta, o botão fica desligado; quando não dá certo, o motivo ocupa o lugar do nome. A
  rede em uso só tem Esquecer.
- **Um plugin** é um app com telas próprias, e uma linha em Ajustes › Plugins: a chave de ligar, Usar como Início, as
  permissões, os ajustes dele e Remover. Um que travou ou quebrou diz isso ali em laranja, com o que fazer, e essa tela
  abre sozinha uma vez ([Plugins](plugins.pt-BR.md)).
- **Permitir?** aparece antes de um plugin novo rodar: ícone, nome, quem assinou e o que ele quer usar, um ícone por linha.
  Sem a assinatura, diz quem fez e que o Pockon não revisou. O Permitir é amarelo nos dois casos.
- **Memória**, em Ajustes: uma barra para os plugins, uma para os apps e uma para o sistema, com quanto está livre.
- **Trabalhando** (24): um trabalho demorado do cérebro, no Início e no Assistente como um cartão com o logo, e numa tela própria com três
  blocos que acendem um por vez, o que ele está fazendo e Parar. Com mais de um, "1 de 2" e Próximo. O resultado é um aviso com OK e Ouvir, em
  amarelo.
- **Agentes** (22) é um desenho para o futuro plugin do agentes.chat; não está no firmware.
- **Tudo funciona sem tocar no vidro** numa placa com PLUS, BOOT e PWR. O item em que os botões estão tem borda amarela
  (branca em volta de um botão amarelo ou vermelho); tocar na tela a esconde.

  | Botão | Apertar | Segurar (0,6 s) | Numa tela com − e + |
  |---|---|---|---|
  | PLUS | próximo item (nos apps sem fim, o próximo vem para o meio), depois o Início ou os apps | Ajustes | mais; segurando, mais rápido |
  | BOOT | abre o item | Assistente | menos; segurando, mais rápido |
  | PWR | volta | desliga o gadget (2,5 s) | salva e volta |

  Um aperto só faz o que está destacado: sem nada destacado, o primeiro mostra o destaque. Assim um aperto às cegas
  nunca responde uma aprovação nem instala uma atualização.
- Uma aprovação que espera resposta e um timer tocando ficam: nenhum gesto fecha ou cobre os dois.
- **Acesso rápido:** Wi-Fi, Som e Economia são interruptores, amarelos quando ligados; Brilho, Volume e Ajustes abrem a
  tela de cada um. Quadrada: blocos. Redonda: ícones em círculo em volta da hora e da bateria. Som desligado cala
  cliques, avisos e aprovações; o timer, o pomodoro e encontrar o gadget ainda tocam. Com o Wi-Fi desligado, avisos e
  aprovações não chegam: a tela de Wi-Fi diz isso, e adicionar uma rede liga de novo. O Bluetooth ganha o interruptor
  dele quando o firmware tiver Bluetooth.

![Os gestos das bordas e o acesso rápido](../design/preview/gestures.png)

- **Falar com o Assistente:** o logo convida; o microfone amarelo e a onda laranja ouvem; a lixeira vermelha diz que
  soltar cancela; três blocos pensam; a resposta rola junto com a voz, e o progresso dela é a barra embaixo (o anel na
  tela redonda). Sem voz para usar, o microfone aparece cortado e a tela diz o que fazer. Veja [Voz](voice.pt-BR.md).
- **Apps padrão:** Assistente, Avisos, Pomodoro, Cronômetro, Timer, Alarme, Meu dia, Ajustes, Lanterna, Relógio.
- **Conectar por QR:** o gadget abre uma rede própria e mostra um QR; o celular entra nela e abre a
  [página de configuração](setup-page.pt-BR.md).
- **Ligar como uma TV** (aprovado em 28/12/2026, [`first.py`](../design/first.py)): 1 de 2, o Wi-Fi; 2 de 2, o painel, com QR Code e seis
  números. Sem painel, a pergunta "Você já tem um painel?" e o QR que ensina a criar um. Mudo, o endereço em amarelo com Endereço e
  Tentar. Deixado para depois, o cartão "Falta o painel" no Início.

![O primeiro uso na placa quadrada](../design/preview/first-square.png)

- **Os painéis salvos** (aprovado em 31/12/2026, [`panels.py`](../design/panels.py)): como as redes do Wi-Fi. O que está em uso tem o certo
  amarelo, os outros uma nuvem, e a última linha é um novo: pelo celular, ou digitado num vidro em que o teclado cabe.
  Do toque em **Conectar** até o painel responder, os três pontinhos do P acendem um depois do outro.
- **Os QR Codes são preto puro no branco puro,** o único lugar fora da paleta: a câmera lê melhor.

![Os painéis salvos, na placa quadrada](../design/preview/panels-square.png)

## Responsivo

> As regras e as telas redondas abaixo foram aprovadas em 2026-12-21.

Um só conjunto de componentes desenha todas as placas, cada uma na sua própria resolução. O componente lê o layout da
tela ([`layout.py`](../design/layout.py)), feito a partir do `screen` no `board.json` da placa; nenhum tamanho é
digitado por placa.

| Regra | Como | 240 × 240 | Redonda 466 × 466 |
|---|---|---|---|
| Medidas e tamanhos da Inter | tamanho de referência × razão de densidade (px/mm ÷ 8,66), arredondado | texto de 15 px | texto de 18 px |
| Um ponto da pixel art | um número inteiro de pixels, no máximo um quarto de px abaixo do tamanho exato | 3 px, 2 px | 4 px, 3 px |
| Área de toque | 7 mm | 61 px | 74 px |
| Largura | a tela menos as margens; na redonda, a corda naquela altura | 216 px | muda com a altura |

Assim, texto e botões medem quase o mesmo em milímetros em todas as placas, e uma tela maior mostra mais, não maior.

O que muda na tela redonda:

- **Voltar** fica no meio, no alto, com o título embaixo: o círculo não tem canto para ele. O texto é centralizado.
- **Um nível ou progresso é um anel** de blocos quadrados na borda, aberto embaixo; numa escolha, cada opção é um
  arco. Os blocos ficam sempre retos, em pixels inteiros. O texto fica dentro do anel (`pk_span_in`), e a barra de
  rolagem espera ele sair.
- **Menos e mais** ficam ao lado do valor, onde o círculo é mais largo.
- **As linhas de lista** têm a largura que o círculo permite na altura delas, e a barra de rolagem é um arco curto à
  direita.
- **Os apps começam no estilo Infinito**, uma colmeia com o Assistente no meio: ícones direto no preto, sem blocos.
- **Os limites de IA continuam em barras**, todas da mesma largura para comparar de relance: anéis lado a lado eram
  difíceis de ler.

![As telas num painel redondo](../design/preview/board-round.png)

Gerar: `python3 design/round.py`.

No firmware as mesmas regras estão em [`pockon/layout.h`](../gadget/include/pockon/layout.h), e cada tela em
[`ui.c`](../gadget/src/ui.c) é escrita uma vez, para a tela de referência. **Para uma placa nova:** escreva o
`board.json`, rode `python3 design/c_export.py` (desenha as fontes da densidade dela, se ainda não existirem) e preencha
o `BOARD_PANEL` no `board_<id>.c`. O [`render_ui`](../gadget/tests/render_ui.c) desenha todas as telas nos dois
formatos e falha quando uma palavra sai do vidro redondo. Uma tela larga e baixa ainda não tem layout próprio.

## O que o firmware desenha

As imagens acima são o design. Estas saem do código do próprio gadget (`ui.c`), com os mesmos dados de exemplo nos dois
formatos: uma versão nova não pode perder nada disso. `python3 design/firmware.py` desenha de novo.

![Todas as telas em 240 × 240](../design/preview/firmware-square.png)

![Todas as telas na redonda de 466 × 466](../design/preview/firmware-round.png)

## Para quem faz plugin

Um plugin pode desenhar as próprias telas, dentro destas regras: cores pelos tokens, toque mínimo de 61 px, a fonte
pixel em pixels inteiros, uma ação amarela por tela e todo texto vindo das traduções. A [API](core-api.pt-BR.md) dá o
mesmo título, os mesmos botões e as mesmas cores das telas do core.

### O plugin do agentes.chat

Aprovado pelo dono em 23/12/2026, como primeira versão visual, e construído em [`plugins/agentes-chat`](../plugins/agentes-chat). Um primeiro
desenho foi recusado: tinha redesenhado os agentes. Agora são os da própria plataforma:
um porte em C ([`bot.c`](../plugins/agentes-chat/bot.c)) do desenho que o agentes.chat usa, com o corpo, os pontos, os olhos, as
expressões, os acessórios, o giro e as figurinhas dele. Estas imagens são feitas por esse código. Ao lado do original num navegador, a 112
e 224 px, a diferença média fica abaixo de 0,4%, nas bordas das formas. De propósito, o chapéu, o boné e os fones são mais claros aqui,
porque o fundo é preto puro.

- A cor é a do agente: a faixa do cabeçalho, o botão principal, as barras e os pontos de página. O amarelo do core só marca as palavras da pessoa, uma data e o valor novo de uma configuração.
- O agente está vivo em todas as telas: respira, olha em volta, escuta, pensa, fala, comemora e dorme.
- O que ele veste nunca sai da tela nem cobre a barra de status: um chapéu alto deixa o corpo menor.
- Um pedido longo ou um agente proposto só pode ser aceito depois de lido até o fim; recusar é sempre possível. O que não cabe se decide
  no app.
- Um toque no agente abre a última conversa com ele (27 a 27b); um toque no nome, embaixo, abre a lista dos agentes.
- As decisões que só o app mostrava (28 a 28f): um voto, um evento, a escolha e o comando de uma missão, uma equipe e configurações.
  Estas e a última conversa foram aprovadas pelo dono em 25/12/2026.

![Na placa quadrada](../design/preview/chat-square.png)

![Na placa redonda](../design/preview/chat-round.png)

Gerar: `python3 design/chat.py`; com `--film`, também o filme deles se mexendo. Precisa de um compilador C.

## Gravador

Telas 29 a 29i, do core ([Gravador](recorder.pt-BR.md)), aprovadas pelo dono em 25/12/2026.

- O vermelho só quer dizer uma coisa: o microfone está gravando. Uma marca cheia enquanto grava, um anel em pausa.
- O tempo é o maior elemento da tela, e as barras se mexem com a voz, para qualquer um ver que ele ouve.
- Quem sai da tela continua vendo a marca vermelha, no Início e na tela de bloqueio.
- O que falta ou deu errado aparece com o motivo e a saída.

![Na placa quadrada](../design/preview/recorder-square.png)

![Na placa redonda](../design/preview/recorder-round.png)

Gerar: `python3 design/recorder.py`.

## Avisos

Telas 30 a 30f, do core ([Avisos](notices.pt-BR.md)), aprovadas pelo dono em 27/12/2026.

- Um aviso de cada vez, com o ícone e o nome de quem mandou, e quantos vêm depois.
- O que espera uma decisão tem dois botões e fica amarelo na lista e no Início.
- Sobre o que a pessoa está usando, só uma faixa.

![Na placa quadrada](../design/preview/notices-square.png)

![Na placa redonda](../design/preview/notices-round.png)

Gerar: `python3 design/notices.py`.

## Meu dia, e um Wi-Fi sem internet

Telas 31 a 32f, do core ([O cérebro](brain.pt-BR.md#rotinas-listas-e-notas)), aprovadas pelo dono em 28/12/2026.

- Uma fileira tem duas linhas: o que é, e como está. O laranja marca o que é para hoje; o que está pausado fica apagado.
- O feito numa lista é uma caixa amarela com um visto, e as palavras se apagam; a fileira fica onde estava.
- Uma resposta que veio da internet diz de onde, embaixo dela.
- Sem internet, o ícone do Wi-Fi fica inteiro, em laranja: o vermelho é de gravação e erros, o amarelo é da ação.

![Na placa quadrada](../design/preview/day-square.png)

![Na placa redonda](../design/preview/day-round.png)

Gerar: `python3 design/day.py`.
