# Conceitos

[English](concepts.md) · **Português**

> As regras estão em [O modelo de plugins](plugin-model.pt-BR.md). Onde esta página for diferente, vale aquela.

Este documento explica cada peça do Pockon, como elas se encaixam e o que acontece com um plugin desde a instalação
até a atualização ou remoção. As palavras em **negrito** são os nomes do projeto e aparecem iguais em todos os
documentos e no código (por isso ficam em inglês).

> Este é o quadro inteiro, com o que ainda vem. O que um plugin já faz no gadget está em
> [Plugins](plugins.pt-BR.md).

## O core

O **core** é o firmware do gadget. É o que faz o gadget funcionar antes de qualquer plugin:

- os drivers do aparelho: tela, toque, botões, microfone, alto-falante, sensor de movimento, bateria;
- o Wi-Fi e a conexão única com o serviço;
- a voz: segurar para falar, ligações, tocar áudio;
- o desenho da tela: fontes escolhidas pela densidade, alvos de toque de pelo menos 7 mm, telas quadradas e
  redondas;
- as capabilities que todo client pode usar: avisos, lembretes, timers, modo foco, lugares, gravação com ata, resumo
  da manhã, bipar para achar o gadget;
- o idioma que o gadget mostra (veja [Idiomas](languages.pt-BR.md));
- o carregador de plugins, a conferência de assinatura e o modo seguro;
- a atualização do core, sempre iniciada pela pessoa (o gadget nunca atualiza o core sozinho).

O core é escrito em C. Ele é compilado uma vez para cada **board**, a descrição de uma placa (pinos, tela,
botões). O código que fala com o aparelho fica numa camada de porta abaixo do core, então o core não sabe em qual
placa está rodando.

O core fica pequeno de propósito. Ele só ganha algo novo quando isso ajuda um ou mais clients. O que é de uma
plataforma só mora no plugin dela.

## Clients

Um **client** é uma plataforma externa que quer usar o gadget: agentes.chat, tucano.sh, OpenBot. Trocar de client é
trocar de plataforma.

Cada client tem duas metades:

1. **O plugin**, que roda no gadget (abaixo).
2. **A metade do client no serviço**, que fala com a API da plataforma: conecta a conta da pessoa, encaminha o que
   ela diz e traz de volta respostas, avisos e pedidos de aprovação. Veja
   [Integrar um client](integrating-a-client.pt-BR.md).

Só plataformas abertas entram como client: quando faltar algo, tem de ser possível abrir um pull request nela.

Existe também um **client genérico**: uma API e um servidor MCP no serviço que qualquer agente, script ou automação
usa para avisar, pedir aprovação, fazer uma pergunta ou mostrar uma tela, sem ninguém escrever um plugin.

## Plugins

Um **plugin** é um arquivo de pacote (`<id>.pockon`). É por ele que tudo o que não é o core chega ao gadget. Como um
mod de jogo, a pessoa instala um arquivo e o core coloca cada parte no lugar certo.

Um plugin tem:

| Parte | Obrigatória | O que é |
|---|---|---|
| **Manifest** | sim | id, nome, versão, a versão da API do core que ele precisa, as capabilities que oferece e exige, os idiomas que traz |
| **Bridge** | no plugin de um client | código nativo que liga o gadget àquele client |
| **Extensions** | não | código nativo que acrescenta capabilities que o core não tem |
| **Assets** | não | imagens, animações, vídeos curtos em H.264, sons |
| **Translations** | sim, se o plugin mostra algum texto | os textos do plugin em todos os idiomas que o core suporta |
| **Assinatura** | sim | prova quem fez o pacote e que nada mudou |

O formato exato está em [Pacote do plugin](plugin-package.pt-BR.md).

### Bridge

A **bridge** é o código que fala por um client no gadget. Ela decide o que o gadget mostra e faz para aquela
plataforma: a tela inicial, o rosto do agente, menus, abas novas, sons, telas de aprovação e de aviso. Ela pode
substituir as telas do core, menos o modo seguro e a atualização.

- Uma bridge fica ativa por vez. Vários plugins podem estar instalados; instalado, ocupa só flash.
- A pessoa troca o client ativo por gesto, por uma sequência de toques ou nos ajustes.
- Os avisos dos clients inativos continuam chegando: o serviço manda como avisos do core, sem rodar as bridges
  deles.

### Extension

Uma **extension** acrescenta uma capability que o core ainda não tem, sem mexer no core. Exemplo: o fabricante de uma
pulseira distribui um plugin cuja extension lê a pulseira por Bluetooth e oferece `band.heart_rate`. Todas as bridges
daquele gadget passam a poder usar.

- O plugin de um client pode trazer extensions junto da bridge.
- Um plugin também pode ser só de extensions, sem bridge.
- As extensions de todos os plugins habilitados carregam quando o gadget liga, porque qualquer bridge pode precisar
  delas.

Algumas coisas não podem ser extension, porque um erro nelas quebraria o gadget para todo mundo: drivers de hardware
novo, qualquer coisa com tempo crítico (áudio, rádio), interrupções e gravação na flash. Essas vão para o core por
pull request, e decidimos juntos se pertencem a ele.

### Capability

Uma **capability** é o nome de uma funcionalidade: `voice.talk`, `notice.show`, `display.video`, `band.heart_rate`.
Não é um arquivo. O core oferece um conjunto de capabilities, e as extensions oferecem mais.

- O manifest lista o que o plugin **oferece** e o que ele **exige**.
- Antes de instalar, o core confere se tudo o que é exigido existe. Se não existir, recusa e diz na tela qual
  capability falta e qual plugin a oferece.
- Durante o uso, o código pede uma capability ao core pelo nome e recebe as funções dela, ou nada. Uma bridge pode
  usar uma capability opcional só quando ela existe, e esconder a função quando não existe.
- Capabilities têm versão principal (`band.heart_rate@1`). Uma mudança que quebra ganha uma versão nova, e os plugins
  antigos continuam usando a antiga.

### Assets

**Assets** são a mídia do plugin: imagens no formato do painel, animações, vídeos curtos em H.264 (o formato que o
gadget Muse usa no mesmo chip), sons.

- Os assets ficam na flash e são lidos em pedaços quando precisa. Um vídeo de 3 MB nunca ocupa 3 MB de memória.
- Decodificar vídeo é pesado para o chip, então tocar vídeo é uma capability do core (`display.video`), escrita uma
  vez em C e otimizada para todos, em vez de cada plugin trazer o próprio decodificador.
- Não existe tamanho máximo fixo para um plugin. O limite é a flash livre da placa, que o core informa. Se um plugin
  ficar lento pelo que carrega, é escolha de quem o fez.

### Translations

Todo texto que um plugin mostra vem das translations, com um arquivo por idioma. O core escolhe o idioma e o plugin
segue. Veja [Idiomas](languages.pt-BR.md).

## O serviço

O **service** (serviço) é o servidor que a pessoa roda: o gadget se conecta nele, e ele se conecta aos clients. Um
programa só serve ao self-host e, depois, a um servidor gerenciado; nunca existem duas versões.

- Escrito em TypeScript (Bun), com Postgres. Aguenta 10 mil gadgets simulados numa máquina só (veja
  [Benchmarks](benchmarks.pt-BR.md)).
- Um painel web: contas, gadgets, clients conectados, redes Wi-Fi extras, atualizações, as chaves de voz da própria
  pessoa.
- Entrega atualizações do core e plugins aos gadgets, e instala pelo painel sem USB.

O gadget fala só com o serviço, por um WebSocket: JSON para controle, quadros binários para áudio e arquivos. Veja
[Protocolo](protocol.pt-BR.md).

## A vida de um plugin

### Instalar

1. O pacote chega ao gadget por um de dois caminhos: pelo USB, no site de instalação, junto com o core ou depois; ou
   pelo Wi-Fi, a partir do serviço, quando a pessoa escolhe um client no gadget ou no painel.
2. O core confere:
   - a assinatura;
   - se foi feito para este chip e para esta versão da API do core;
   - se toda capability exigida existe;
   - se cabe na flash livre;
   - se traz todos os idiomas que o core suporta.
   Qualquer falha para a instalação, mantém a versão anterior e mostra na tela o que está errado e como resolver.
3. O core coloca cada parte no lugar: o código na área de plugins, os assets e as traduções junto dele. A versão nova
   fica ao lado da antiga até provar que funciona (abaixo).

### Ligar

1. O core sobe, conecta no Wi-Fi e carrega as traduções do idioma ativo.
2. Carrega as extensions de todos os plugins habilitados e registra as capabilities delas.
3. Carrega a bridge do client ativo e a inicia.
4. O código dos plugins roda na PSRAM (os 8 MB de memória extra), nunca na RAM interna, que é do Wi-Fi, do áudio e da
   tela. Carregar uma bridge de 1,4 KB levou 6,4 ms na placa Waveshare.

### Rodar

- O código do plugin só roda quando o core chama: uma mensagem do client, um toque, um timer que ele pediu, uma tela
  para desenhar. Ele nunca fica em laço nem espera por conta própria, e nunca decide quando o gadget dorme.
- A bridge conversa com a metade do client no serviço por um canal próprio dentro da conexão do gadget.
- As regras do código de plugin (quanto tempo pode levar, que memória pode usar) estão na
  [API do core](core-api.pt-BR.md).

### Quando um plugin falha

- Um pacote corrompido ou incompatível nunca roda: o core diz o motivo e segue sem ele.
- Se o código do plugin travar, o watchdog pega, o gadget reinicia sem aquele plugin (modo seguro) e a tela diz qual
  plugin falhou e o que fazer. No teste na Waveshare, isso levou 3,7 s.
- Um plugin lento repetidas vezes aparece marcado como lento na tela, com o nome dele.

### Atualizar e remover

- O core e cada plugin se atualizam separados. O plugin declara de qual versão da API do core precisa; se o core for
  antigo, o gadget diz para atualizar o core primeiro.
- Uma versão nova só vira a atual depois que o gadget liga e roda com ela. Senão, a versão anterior volta.
- Remover um plugin libera a flash dele. Os ajustes dele são apagados junto.

## Memória do gadget

Números da placa Waveshare ESP32-S3 (16 MB de flash, 8 MB de PSRAM), firmware Charm 0.27.2:

| Memória | Tamanho | Quem usa |
|---|---|---|
| RAM interna | 342 KB, uns 160 KB livres em uso | só o core (Wi-Fi, TLS, áudio, tela). Plugins nunca usam. |
| PSRAM | 8 MB, uns 6,7 MB livres em uso | código e dados dos plugins |
| Flash | 16 MB | dois espaços de 4 MB para o core (para a atualização poder voltar), e o resto para plugins e assets |
