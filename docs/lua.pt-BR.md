# Plugins em Lua

[English](lua.md) · **Português**

> **Em teste, no ramo `feat/lua-plugins`.** Nenhum firmware publicado tem isto ainda, e os nomes podem mudar.

Um plugin pode ser um texto, `main.lua`, no lugar de código compilado. O mesmo pacote serve para toda placa, e quem o faz não
precisa de compilador. O resto é igual ao de [qualquer plugin](plugin-model.pt-BR.md): manifesto, permissões, ícone, textos,
sons, assinatura e o [tradutor](translators.pt-BR.md) no serviço.

## Onde cada coisa roda

| Parte | Onde fica | O que faz |
|---|---|---|
| O motor Lua 5.5 | Dentro do firmware, uma vez só | Roda todos os plugins em Lua |
| `main.lua` | No pacote, na área de plugins da flash | Telas, toques, tempo, sons, sensores |
| O que o plugin usa enquanto roda | Memória externa (PSRAM), até o `ram_kb` do manifesto | Devolvido quando ele sai da tela |
| `translator.js` | No serviço do Pockon | Internet, login, contas grandes; manda ao gadget só o pronto |

Lua sozinho não lê sensor, não faz HTTP e não abre JSON: ele só tem o que o Pockon lhe entrega, em `pk`.

## O que o plugin sabe do gadget

`pk.device()` responde na hora, então um plugin só serve para todas as placas:

| Campo | O que é |
|---|---|
| `board`, `version`, `api`, `language` | Modelo, versão do Pockon, versão da API, idioma |
| `width_px`, `height_px`, `px_per_cm`, `round`, `colors` | A tela: pontos, densidade, se é redonda, quantas cores |
| `motion` | Se há sensor de movimento |
| `battery` (ausente quando não se sabe), `charging`, `online` | Como está agora |
| `ram`, `ram_used` | Memória do plugin, em bytes |
| `can["motion:read"]` | Cada permissão, se foi dada |

`pk.canvas()` dá o espaço de desenho em unidades (`w`, `h`, `top`, `bottom`, `touch`, `round`): o mesmo tamanho para o olho em toda tela.

## O que existe no gadget

| Recurso | LCD-1.54 | AMOLED-1.75C | MUMA 1.54 | Em Lua |
|---|---|---|---|---|
| Tela | 240 x 240 | 466 x 466, redonda | 240 x 240 | Sim, qualquer cor, fonte e fundo |
| Toque | Sim | Sim | Sim | Sim: `pk.area`, `tap`, e o movimento inteiro em `drag` |
| Movimento (gravidade) | Sim | Sim, eixos a conferir | Não tem | `pk.motion()`, com `motion:read` |
| Giroscópio | Tem | Tem | Não tem | **Ainda não**: o sistema não o lê |
| Alto-falante | Sim | Sim | Sim | `pk.cue`, `pk.play`, `pk.say` |
| Microfone | Sim | Sim | Sim | Só as palavras: `pk.listen`, `heard`. O som em si, não |
| Bateria e carga | Sim | Sim | Sim | `pk.device()` |
| Botões | BOOT, PLUS, PWR | BOOT, PWR | BOOT, PWR | Só pelo foco do sistema, sem leitura direta |
| Wi-Fi | Sim | Sim | Sim | `online`; os pedidos passam pelo tradutor |
| Bluetooth | O chip tem | O chip tem | O chip tem | **Ainda não**: o Pockon não o liga |
| Pinos, I2C, arquivos | Sim | Sim | Sim | Não, de propósito: são do sistema |

## O que o sistema oferece

Tudo da [API](core-api.pt-BR.md), menos `provide` e `capability`, que trocam funções em C entre plugins.

| Para | Em `pk` |
|---|---|
| Cores e formas | `rgb` `tone` `rect` `circle` `ring` `art` `icon` `lens` `fade` |
| Letras | `text` `width` `paragraph` `pixel_text` `pixel_width` `readable`; `write` com uma fonte do pacote |
| Tela | `canvas` `device` `pixels` `span` `title` `status` `button` `area` `redraw` `redraw_rows` |
| Navegar | `push` `pop` `pages` `fixed` `scroll` `scroll_end` `scroll_rest` `scroll_to` `show` `busy` `toast` |
| Tempo | `timer` `stop` `now` `clock` |
| Som e voz | `cue` `play` `sound_for` `say` `say_as` `hush` `listen` `voice` |
| Avisos | `notice` `notify` `notice_over` |
| Lembrar | `keep` `kept`, até 480 bytes |
| Serviço | `ask` (2048 bytes vão, 4096 voltam, um por vez), `json` |
| Outros | `motion` `t` `language` `log` |

O Pockon chama as funções que o script tiver: `open` `close` `draw` `press` `tap` `drag` `tick` `page` `answer` `message` `heard` `said`
`notice` `language` `stop`. De Lua há `math`, `string`, `table` e `utf8`.

## O que é barrado

- Uma chamada tem 250 ms, e a primeira leitura do arquivo 1,5 s. Passou, termina com um erro.
- O erro aparece na tela com a linha, e o gadget segue. O que escapar cai no [modo seguro](plugins.pt-BR.md) de todo plugin.
- Não há arquivo, rede, `load`, `require`, corrotina nem `__gc`.
- Números têm 32 bits: inteiros até 2.147.483.647 e frações com cerca de 7 algarismos.

## Quanto custa

Medido numa LCD-1.54 com o Wi-Fi ligado e o gadget conectado:

| O quê | Custo |
|---|---|
| O motor no firmware | 105 KiB de flash, uma vez para todos os plugins |
| Memória interna rápida | 16 bytes |
| Pilha que todos os plugins dividem, na PSRAM | 32 KiB, no lugar de 12 |
| Um painel da semana, aberto, com letras próprias | 61 KiB da PSRAM, devolvidos ao fechar |
| Uma página de texto, aberta | 30 KiB da PSRAM |
| O painel da semana se mexendo sem parar | 32 quadros por segundo, 6,7 ms para desenhar cada um |
| A linguagem contra C, na mesma tela | 1,3 ms a mais por quadro; conta pesada é umas 40 vezes mais lenta |

Dez scripts feitos para quebrar o gadget (laços sem fim, recursão, toda a memória, buscas lentas) terminaram com um erro, e
nenhum o reiniciou. `gadget/tests/test_script.c` tem esses e mais alguns.

## A regra do dono sobre limites (01/01/2027)

A pessoa cria o que quiser, e o limite é o aparelho: cabe a ela o bom senso de não gastar a memória toda. Os limites abaixo que são só
escolha nossa devem subir ao que o gadget aguenta. Ficam o freio de tempo, porque sem ele um erro trava a tela, e as permissões.

| Exemplo dele | O que falta |
|---|---|
| Jogo de inclinar, como o Enduro ou o avião do Atari | Imagens do pacote; o giroscópio, se só a gravidade não bastar |
| Nível só na horizontal, calibrado | Nada na API; falta fazer |
| Lembrete de água a cada hora | Testar um script com a tela em outro lugar |
| Monitor de passagens | De onde vêm os preços, e o teste de um script com a parte do serviço |
| Qualquer app animado, com qualquer imagem | Imagens do pacote, acentos nas letras próprias |

## Uma tela do sistema, em Lua

A grade de apps foi escrita de novo em Lua, com ícones próprios, para ver se a aparência do sistema pode ser feita assim enquanto o resto fica
em C (01/01/2027, com o dedo sempre em movimento, no máximo 30 imagens por segundo):

| O tempo trabalhando enquanto se move | Em C | Em Lua, com o script rodando em cada faixa | Em Lua, uma vez por imagem |
|---|---|---|---|
| LCD-1.54 | 65% | 73% | 68% |
| AMOLED-1.75C | 82% | 88% | 84% |

A tela é desenhada em faixas, até dez na placa redonda, e o script rodava em cada uma. Agora ele roda na primeira e o que ele desenha fica
guardado, até 12 KiB na PSRAM; as outras faixas repetem isso em C. O que não couber roda como antes. A imagem é a mesma.

`pk.lens(x, y, escala, luz)` desenha o que vem depois menor e mais escuro em volta de um ponto, e `pk.lens()` encerra: é assim que os blocos
encolhem perto da borda da tela redonda. `pk.fade(y, h)` escurece o que já foi
desenhado a partir de `y` até ficar preto, como as listas fazem acima da faixa que se arrasta para ir à Home.

### O movimento inteiro do dedo

`drag(what, x, y, vx, vy)` acompanha um dedo em movimento, nas mesmas unidades do desenho:

- `"start"`: onde ele tocou. Responder `false` deixa o dedo para o sistema, para rolar ou voltar; qualquer outra resposta fica com ele até sair.
- `"move"`: onde está agora, no máximo uma vez por imagem.
- `"end"`: onde saiu, e a velocidade em unidades por segundo.

Um dedo que toca na borda do vidro nunca chega aqui: dali o sistema vai à Home, volta e abre os ajustes rápidos, então nenhum plugin prende
a pessoa. Um script sem `drag` funciona como antes.

Com ele o estilo infinito dos apps também foi escrito em Lua: arrasta para todos os lados, mantém a velocidade e assenta no app mais próximo.

| O tempo trabalhando enquanto se move, estilo infinito | Em C | Em Lua |
|---|---|---|
| LCD-1.54 (duas medidas) | 44% e 46% | 47% e 47% |
| AMOLED-1.75C (uma medida limpa: nas outras um plugin estava sendo instalado) | 72% | 75% |


## Os limites, e o motivo de cada um

| Limite | Por quê | Dá para mudar? |
|---|---|---|
| 250 ms por chamada, 1,5 s para abrir | Um laço sem fim não prende o gadget | Sim |
| Memória do `ram_kb`, até 2 MB | A mesma regra dos plugins nativos | Regra do sistema |
| JSON de até 16 KB e 24 níveis; do serviço chegam até 4 KB por vez | Pilha e memória pequenas | Em parte |
| 480 bytes guardados | A mesma regra dos plugins nativos | Regra do sistema |
| Sem arquivo, rede, `load` e `require` | Segurança: o que sai do gadget passa pelo serviço e pelas permissões | Não é desejado |
| Números de 32 bits | É o que o chip faz rápido | Possível, mais lento |

**Letras próprias** (`pk.write`): qualquer família e peso cuja licença permita, convertidos antes em imagem. Cada tamanho e cada peso é
um arquivo. Não há mudança livre de tamanho nem rotação na hora. Cada texto tem uns 40 caracteres no máximo e, **por enquanto, sem
acentos**, o que precisa ser resolvido. As letras do sistema (`pk.text`) têm acentos e oito tamanhos.

## Não está pronto

- Imagens prontas do pacote (fotos, ícones de uma plataforma); hoje há `art`, `icon` e `write`.
- Fazer a fonte `.fnt` a partir de um `.ttf`: ainda é feita à parte.
- Um plugin em Lua com tradutor, do serviço até a tela, ainda não foi testado.
- Bateria, e Lua junto com a voz, ainda não foram medidos.
