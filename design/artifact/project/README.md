# Pockon

O sistema de design do Pockon, o gadget de bolso aberto para agentes de IA. Versão 1, aprovada em 21/12/2026, para a tela quadrada
de 240 × 240 px (1,54", 8,66 px por mm) e para a redonda de 466 × 466 px (AMOLED de 1,75", 10,48 px por mm). Tudo aqui sai da mesma fonte que o firmware usa, em
[`design/`](https://github.com/luizgustavosaraiva/pockon/tree/main/design) no repositório: uma tela daqui é a tela do
gadget, pixel por pixel.

![Todas as telas](/_blob/be257393a5572f4798c6194aa4e1b578)

## A ideia

O Pockon nasce do logo: um P de pixels que liga. A interface segue o mesmo desenho.

- **Pixel de verdade.** Ícones, a fonte de títulos e números, os cantos e as barras são arte em pixel, numa grade de
  pontos de 3 px. Nada é suavizado: cada ponto é um bloco inteiro de pixels.
- **Escuro, com uma cor só para olhar.** O fundo é preto puro, que na AMOLED é pixel apagado. Amarelo é a única ação principal da tela; laranja e
  vermelho aparecem pequenos, para destaque e estado.
- **Grande para o dedo.** Nenhum toque menor que 7 mm (61 px). Por isso a grade de apps mostra 4 por vez, e as listas,
  3 linhas por tela, com barra de rolagem.
- **Pouco texto.** Um título, uma frase, os botões. Texto corrido em Inter, que lê bem pequeno; o resto, na fonte pixel.

## Cores

| Token | Hex | Uso |
|---|---|---|
| `black` | `#000000` | fundo de todas as telas; na AMOLED o pixel fica apagado e não gasta |
| `lead` | `#1A1B1E` | o escuro da marca: texto sobre amarelo, botão do interruptor, módulos do QR |
| `graphite` | `#2A2C31` | superfícies: blocos de app, linhas, cartões, botão secundário |
| `raised` | `#3A3D44` | pressionado, trilho do interruptor e das barras, toast |
| `dim` | `#858A93` | ícone desligado, texto desativado, dicas (6,1:1 no black) |
| `silver` | `#C3C7CC` | texto secundário e valores (12,4:1) |
| `paper` | `#F4F4F2` | texto e ícones (19,1:1) |
| `yellow` | `#FFC20E` | a única ação principal, o "ligado", o foco; texto lead sobre ele (10,6:1) |
| `orange` | `#FF5A1F` | contagem, seleção, "procurando", o modo foco (6,7:1) |
| `red` | `#E5241B` | gravando, erro, ação destrutiva, como forma; texto papel sobre ele só a partir de 19 px semibold (4,1:1) |

`raised`, `dim` são novos, só para as telas do gadget; os outros são os da marca.

![Cores](/_blob/323424dfc621f8d76545103792cb23f2)

## Tipografia

Duas famílias, cada uma no seu papel:

- **Pockon Pixel**, a nossa, numa grade de 5 × 7 pontos como as células do logo. Títulos (`AJUSTES`), rótulos
  (`FOCO · 2 DE 4`), números grandes (relógio, cronômetro, valores). Sempre em maiúsculas, com os acentos do português.
  Desenhada com um número inteiro de pixels por ponto: 2 para rótulos e títulos, 4 para valores, 5 a 7 para números.
- **Inter** (licença OFL) para o texto que se lê: linhas de lista 17/600, botões 18/650, títulos de aviso 19/650,
  texto 15/500, legendas 14.

![Tipografia](/_blob/c6979824f7b6ca9d3682dced9ea7e518)

## Ícones

Arte em pixel, como o logo. Ícones do sistema em 9 × 9 pontos (2 px por ponto na barra de status, 3 px nas linhas e
botões); ícones de app em 16 × 16 pontos (3 px: 48 px na tela inicial). O ícone do Assistente é o próprio logo.

Cada conexão tem três estados, sempre no mesmo desenho:

| Estado | Wi-Fi | Bluetooth |
|---|---|---|
| ligado e conectado | ondas em papel | runa em papel com dois pontos amarelos |
| ligado, sem conexão | ondas apagadas e o ponto laranja (procurando) | runa em papel |
| desligado | ondas apagadas e um risco | runa apagada e um risco |

![Ícones](/_blob/a44039c5268b456c9a46343cb0286fe8)

Nada de contagem dentro do ícone: a contagem é o selo laranja do bloco, fora do desenho.

## Componentes

![Componentes](/_blob/18f3dce5d12b65da121759a7fe261874)

| Componente | Medidas | Regra |
|---|---|---|
| Botão | 61 px de altura, canto em degrau de 6 px | primário amarelo (um por tela), secundário grafite, destrutivo vermelho, desativado grafite com texto `dim` |
| Botão de ícone | 61 × 61 ou maior | ícone de 9 × 9 a 3 px |
| Menos e mais | botões de ícone | um toque é um passo; segurando, repete e acelera. O timer vai de 1 em 1, depois 5, depois 10 |
| Linha de lista | 216 × 62 | ícone, rótulo, valor em `silver`, e `>` quando abre outra tela; ou um interruptor |
| Interruptor | 44 × 24 dentro da linha | ligado: trilho amarelo, botão chumbo à direita |
| Barra em segmentos | 12 px | nível (brilho, volume) em amarelo, progresso (pomodoro) em laranja |
| Barra de rolagem | 3 px na margem direita | aparece sempre que a lista tem mais que cabe; o polegar mostra o trecho na tela |
| Bloco de app | 108 × 92 | ícone 48 px e nome |
| Barra de status | 24 px, só na tela inicial | hora em pixel, depois bateria, Wi-Fi e Bluetooth |
| Título | 40 px | voltar à esquerda, título pixel no meio, uma ação à direita |
| Pontos de página | 6 × 6 | página atual em papel |
| Toast | 216 × 52, `raised` | ícone amarelo e uma frase; some sozinho |
| QR Code | módulos de 4 px sobre papel | zona livre de 2 módulos; para entrar na rede do gadget |

Cantos: em vez de arredondados, em degrau de pixel de 3 px (selo, interruptor, toast) ou 6 px (o resto).

## Telas

Início (relógio), os apps nos três estilos e a tela que escolhe um, uma rede salva, Ajustes (com rolagem), Wi-Fi, Conectar Wi-Fi por QR, Brilho, Volume,
Cronômetro, Timer, Pomodoro, Aviso, Aprovação, Ouvindo, Desligar, Toast, Versão nova, Atualizando, Limites da IA, Tela apaga, Desligamento e Idioma (uma linha por idioma; na primeira vez que liga, um globo amarelo no lugar do título).

- **O teclado** (telas redondas, `design/keyboard.py`, aprovado em 25/12/2026): quatro fileiras com a largura do vidro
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
  abre sozinha uma vez.
- **Permitir?** aparece antes de um plugin novo rodar: ícone, nome, quem assinou e o que ele quer usar, um ícone por linha.
  Sem a assinatura, diz quem fez e que o Pockon não revisou. O Permitir é amarelo nos dois casos.
- **Memória**, em Ajustes: uma barra para os plugins, uma para os apps e uma para o sistema, com quanto está livre.
- **Trabalhando** (24): um trabalho demorado do cérebro, no Início e no Assistente como um cartão com o logo, e numa tela própria com três
  blocos que acendem um por vez, o que ele está fazendo e Parar. Com mais de um, "1 de 2" e Próximo. O resultado é um aviso com OK e Ouvir, em
  amarelo.
- **Agentes** (22) foi o primeiro desenho para o agentes.chat; vale o do plugin, no fim desta página.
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

![Os gestos das bordas e o acesso rápido](/_blob/7a3da16227c77a2edba32841c0534b0b)

![Bloqueio, apps sem fim, só botões e segurar para falar](/_blob/34a3de7d1daa30329a5f8b1e343fc2fe)

- **Falar com o Assistente:** o logo convida; o microfone amarelo e a onda laranja ouvem; a lixeira vermelha diz que
  soltar cancela; três blocos pensam; a resposta rola junto com a voz, e o progresso dela é a barra embaixo (o anel na
  tela redonda). Sem voz para usar, o microfone aparece cortado e a tela diz o que fazer.
- **Apps padrão:** Assistente, Avisos, Pomodoro, Cronômetro, Timer, Alarme, Lembretes, Ajustes, Lanterna, Relógio.
- **Conectar Wi-Fi:** o gadget abre uma rede própria; o QR leva o celular até ela, e o celular abre a página para
  escolher a rede da casa. A página também tem o endereço do painel, e os plugins acrescentam os campos deles.
- **Atualizar (OTA):** o gadget procura versão nova a cada hora no Wi-Fi e em Ajustes › Atualizar; só baixa depois de
  a pessoa tocar em Atualizar.
- **Limites da IA:** uma barra por ferramenta (Claude Code, Codex…), amarela, laranja a partir de 70 % e vermelha a
  partir de 90 %, com quando renova. O número fica em papel; a cor fica na barra.

## Responsivo

Os mesmos componentes desenham todas as placas, cada uma na resolução dela, como um site no celular e no computador.
Nunca uma tela de 240 ampliada.

| Regra | Como | 240 × 240 | Redonda 466 × 466 |
|---|---|---|---|
| Medidas e texto em Inter | tamanho de referência × densidade (px/mm ÷ 8,66) | texto de 15 px | texto de 18 px |
| Ponto da arte em pixel | sempre um número inteiro de pixels | 3 px | 4 px |
| Toque mínimo | 7 mm | 61 px | 74 px |
| Largura | na redonda, a corda do círculo naquela altura | 216 px | muda com a altura |

O que muda no círculo:

- **Voltar** fica no alto, no meio, com o título embaixo.
- **Níveis e progresso** viram um anel de blocos na borda, aberto embaixo. O texto fica dentro do anel, e a barra de rolagem espera ele sair. **Menos e mais** ficam ao lado do valor.
- **As listas** acompanham a curva, e a barra de rolagem é um arco curto à direita.
- **Os apps** começam no estilo Infinito, uma colmeia com o Assistente no meio, sem blocos atrás dos ícones.
- **Os limites da IA** continuam em barras horizontais com o percentual, todas da mesma largura.

![Telas redondas](/_blob/cfdaa0bd481da6a969f42bab9498e4a8)

## O plugin do agentes.chat

Aprovado em 23, 24 e 25/12/2026, em **chat-square** e **chat-round** (Folhas). O plugin as desenha ao vivo no gadget.

- Os agentes são os da própria plataforma: um porte em C (`plugins/agentes-chat/bot.c`) do desenho do agentes.chat, com o corpo, os
  pontos, os olhos, as expressões, os acessórios, o giro e as figurinhas dele. As imagens são feitas por esse código.
- A cor é a do agente: a faixa do cabeçalho, o botão principal, as barras e os pontos de página. O amarelo do core só marca as palavras da pessoa, uma data e o valor novo de uma configuração.
- O agente está vivo em todas as telas: respira, olha em volta, escuta, pensa, fala, comemora e dorme.
- Um pedido longo ou um agente proposto só pode ser aceito depois de lido até o fim; recusar é sempre possível.
- Uma pergunta do agente (26 a 26f) tem dois botões da mesma cor, ou uma lista quando são três ou mais respostas. Segurar a tela responde falando.
- Enquanto ele pensa, um toque pergunta se é para parar (25e-stop, de 24/12/2026, ainda a aprovar). As joinhas saíram.
- Um toque no agente abre a última conversa com ele (27 a 27b); um toque no nome, embaixo, abre a lista dos agentes.
- Votos, eventos, missões, equipes e configurações se decidem no gadget (28 a 28f), só quando tudo foi mostrado.

![Na placa quadrada](/_blob/aae171cc3a4139706dec166cd57c65e9)

![Na placa redonda](/_blob/bb42be7fde4468b36f0f37634c1fb166)

## O gravador

Aprovado em 25/12/2026 (telas 29 a 29i), em **recorder-square** e **recorder-round** (Folhas). É do core.

- O vermelho só quer dizer uma coisa: o microfone está gravando. Uma marca cheia enquanto grava, um anel em pausa.
- O tempo é o maior elemento da tela, e as barras se mexem com a voz.
- Quem sai da tela continua vendo a marca vermelha, no Início e na tela de bloqueio.
- Depois da ata pronta, ele pergunta se o áudio fica ou se fica só o texto.

![Na placa quadrada](/_blob/91af5908dec701f5506f70f65918509a)

![Na placa redonda](/_blob/99a30c1871ca562e74d955fbf09ae2cc)

## Os avisos

Aprovado em 27/12/2026 (telas 30 a 30f), em **notices-square** e **notices-round** (Folhas). É do core: uma fila só.

- Um aviso de cada vez, com o ícone e o nome de quem mandou, e quantos vêm depois.
- O que espera uma decisão vem primeiro, tem dois botões, e fica amarelo na lista e no Início.
- Sobre o que a pessoa está usando, só uma faixa.

![Na placa quadrada](/_blob/9a3183ddd19ecd9342fba59c55c923ce)

![Na placa redonda](/_blob/ba156d69a33cff94a793041b55f6a886)

## Meu dia, e um Wi-Fi sem internet

Aprovado em 28/12/2026 (telas 31 a 32f), em **day-square** e **day-round** (Folhas). É do core.

- Uma fileira tem duas linhas: o que é, e como está. O laranja marca o que é para hoje; o que está pausado fica apagado.
- O feito numa lista é uma caixa amarela com um visto, e a fileira fica onde estava.
- Uma resposta que veio da internet diz de onde, embaixo dela.
- Sem internet, o ícone do Wi-Fi fica inteiro, em laranja: o vermelho é de gravação e erros, o amarelo é da ação.

![Na placa quadrada](/_blob/2ea60c4acceaf703e9ec443b8abfbbcf)

![Na placa redonda](/_blob/44ad8a45f0022025cc2c3ec0fb89c943)

## Ligar como uma TV

Aprovado em 28/12/2026 (telas 33 a 33g), em **first-square** e **first-round** (Folhas). 1 de 2, o Wi-Fi; 2 de 2, o painel, com QR Code e seis
números. Sem painel, a pergunta "Você já tem um painel?" e o QR que ensina a criar um. Mudo, o endereço em amarelo com Endereço e Tentar.
Deixado para depois, o cartão "Falta o painel" no Início.

![Na placa quadrada](/_blob/bfa8f7a1e549be487251fe8500d81c60)

![Na placa redonda](/_blob/b8852e4de6d349f0e692d7bba0ad7b1d)

## Os painéis salvos

Aprovado em 31/12/2026 (telas 34 a 34e), em **panels-square** e **panels-round** (Folhas). Como as redes do Wi-Fi: o painel em uso tem o certo
amarelo, os outros uma nuvem, e a última linha é um novo, pelo celular ou digitado num vidro em que o teclado cabe. Os QR Codes são preto puro no
branco puro, o único lugar fora da paleta, para a câmera ler melhor. Do toque em Conectar até o
painel responder, os três pontinhos do P acendem um depois do outro.

![Na placa quadrada](/_blob/495c7211b62a4d752dbf41067f5a0c52)

![Na placa redonda](/_blob/3a40f3d4f31c406a27a5a0b966c0f880)

## O que o firmware desenha

As imagens acima são o design. Estas saem do código do próprio gadget. A tela de Limites da IA, a de ouvindo
e a de segurar para falar ainda existem só no design.

![Todas as telas em 240 × 240](/_blob/325dd77feb2ee65c72444e15695d833d)

![Todas as telas na redonda](/_blob/84b0b6d1e47eb2ab2b83dda56764916c)

## Página de configuração do Wi-Fi

A página que o gadget serve para o celular, feita com os mesmos tokens, ícones e fonte pixel. Um arquivo só, sem
nada da internet.

![Página de configuração](/_blob/758acb64a5e9e677975f1f48f9a1672b)

## O logo

![Grade do logo](/_blob/71cea54994d85dae19de6c291f98d9a9)

O P branco de pixels com três pontos de sinal (amarelo, laranja, vermelho), numa grade de 8 × 10. Ele também é a tela
de ligar e de desligar, com os três tons "tum, dan, dan".

## Para quem faz um plugin

Um plugin pode desenhar as próprias telas, mas dentro destas regras: as cores pelos tokens, o toque mínimo de 61 px,
a fonte pixel em números inteiros de pixels, uma ação amarela por tela, e todo texto vindo das traduções. A API dá o mesmo título, os mesmos botões e as mesmas
cores das telas do core.
