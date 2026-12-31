# Pockon

[English](README.md) · **Português**

<p align="center"><img src="assets/brand/png/banner.png" width="800" alt="Pockon: an open pocket gadget for AI agents"></p>

[![CI](https://github.com/luizgustavosaraiva/pockon/actions/workflows/ci.yml/badge.svg)](https://github.com/luizgustavosaraiva/pockon/actions/workflows/ci.yml)
[![Licença: AGPL-3.0](https://img.shields.io/badge/licen%C3%A7a-AGPL--3.0-blue.svg)](LICENSING.pt-BR.md)
[![Estrelas no GitHub](https://img.shields.io/github/stars/luizgustavosaraiva/pockon?style=flat&logo=github)](https://github.com/luizgustavosaraiva/pockon/stargazers)
[![ESP-IDF v6.1.1](https://img.shields.io/badge/ESP--IDF-v6.1.1-e7352c.svg)](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/)
[![Chip: ESP32-S3](https://img.shields.io/badge/chip-ESP32--S3-informational.svg)](boards/README.pt-BR.md)
[![Plugins: C | Rust](https://img.shields.io/badge/plugins-C%20%7C%20Rust-orange.svg)](docs/creating-a-plugin.pt-BR.md)
[![Idiomas: en | pt-BR](https://img.shields.io/badge/idiomas-en%20%7C%20pt--BR-green.svg)](docs/languages.pt-BR.md)
[![PRs bem-vindos](https://img.shields.io/badge/PRs-bem--vindos-brightgreen.svg)](CONTRIBUTING.pt-BR.md)

**[pockon.com](https://pockon.com)**: veja, escolha uma placa e instale pelo navegador.

O Pockon é um gadget de bolso aberto para agentes de IA, que funciona com qualquer plataforma. Um firmware faz o
gadget funcionar, e um único arquivo de plugin liga o gadget à plataforma que você já usa: agentes.chat, tucano.sh,
OpenBot, ou o seu próprio agente pela API e pelo MCP genéricos. É como um mod de jogo: você instala um pacote e o
gadget ganha as telas, o visual e as funções daquela plataforma.

Estado: início. A documentação abaixo é o contrato, em revisão. O core está sendo extraído do firmware do
[Agentes Charm](https://github.com/luizgustavosaraiva/agentes-charm), que já roda nas placas suportadas; o carregador
de plugins, o formato do pacote e o serviço foram medidos em hardware de verdade (veja
[Benchmarks](docs/benchmarks.pt-BR.md)).

## As peças

| Nome | O que é |
|---|---|
| **Core** | O firmware do gadget: drivers, Wi-Fi, conexão com o serviço, voz, áudio, desenho da tela, idioma, modo seguro. Um build por placa. |
| **Board** | A descrição de uma placa (pinos, tela, botões, sensores). O core é compilado uma vez para cada board. |
| **Client** | Uma plataforma externa que quer usar o gadget: agentes.chat, OpenBot, tucano.sh. |
| **Plugin** | Um arquivo de pacote que o core instala, separado do firmware. Cada client distribui um plugin. |
| **Bridge** | A parte do plugin que liga o gadget ao client. Todo plugin de client tem uma. |
| **Extension** | A parte do plugin que acrescenta uma funcionalidade que o core ainda não tem (por exemplo, ler uma pulseira). Um plugin pode ter quantas quiser, e pode existir um plugin só de extensions. |
| **Capability** | O nome de uma funcionalidade, como `display.video` ou `band.heart_rate`. O core e as extensions *oferecem* capabilities; o manifest do plugin diz quais ele *oferece* e quais ele *exige*. |
| **Assets** | A mídia dentro do plugin: imagens, animações, vídeos curtos em H.264, sons. |
| **Translations** | Os textos do plugin em todos os idiomas que o core suporta (hoje inglês e português). |
| **Service** | O servidor que a pessoa roda (self-host primeiro). Fica entre o gadget e os clients. |

```
               gadget                                     service                    clients
 ┌─────────────────────────────────┐            ┌──────────────────────┐
 │ plugin  agentes-chat.pockon     │            │ metade do client:    │       ┌──────────────┐
 │  ├ bridge ─────────────────────────────┐     │  agentes-chat  ──────────────▶ agentes.chat │
 │  ├ extensions                   │      │     │  tucano        ──────────────▶ tucano.sh    │
 │  ├ assets, translations         │      │     │  api + mcp     ◀──────────────  qualquer    │
 │  └ manifest                     │      │     │                      │       │  agente      │
 ├─────────────────────────────────┤      │     │                      │       └──────────────┘
 │ core  (um build por placa)      │◀─────┴────▶│ WebSocket: JSON para │
 │  drivers, voz, tela, idiomas,   │  uma só    │ controle, binário    │
 │  capabilities, carregador       │  conexão   │ para áudio e arquivos│
 └─────────────────────────────────┘            └──────────────────────┘
```

Com 4 placas e 4 clients, são 4 firmwares e 4 plugins, nunca 16 combinações.

## Regras que valem para todos

- **O desempenho de hoje é o piso.** Nada entra se a tela, o áudio, o tempo de resposta ou a bateria piorarem,
  medido no aparelho.
- **Tudo na tela.** Nenhum estado preso nem bipe mudo: o gadget sempre diz o que aconteceu e como resolver,
  inclusive quando um plugin falha.
- **O gadget nunca fica preso.** O modo seguro e a atualização do core continuam alcançáveis, faça o plugin o que
  fizer.
- **Dois idiomas desde o primeiro dia.** O core escolhe o idioma (inglês ou português). Todo plugin traz seus
  textos nos dois, e todo client manda texto no idioma do gadget.
- **Código 100% em inglês.** Nomes, comentários, nomes de arquivo e registros.

## Documentação

### Comece por aqui

| Você é... | Leia |
|---|---|
| Quem vai usar um Pockon | **[Comece a usar](docs/getting-started.pt-BR.md)**: gravar a placa, subir o seu painel, instalar um plugin |
| [Auto-hospedagem](docs/self-hosting.pt-BR.md) | O seu próprio Pockon no Dokploy, Coolify, Portainer ou em qualquer servidor |
| Curioso sobre o projeto | esta página, depois [Conceitos](docs/concepts.pt-BR.md) |
| Uma plataforma que quer o próprio plugin | [Criar um plugin](docs/creating-a-plugin.pt-BR.md), [Integrar um client](docs/integrating-a-client.pt-BR.md), [Publicar um plugin](docs/publishing-a-plugin.pt-BR.md) |
| Alguém trazendo uma placa nova | [Placas](boards/README.pt-BR.md), [Acrescentar uma placa](docs/adding-a-board.pt-BR.md) |
| Alguém contribuindo com código ou documentação | [Como contribuir](CONTRIBUTING.pt-BR.md), [Mantenedores](MAINTAINERS.pt-BR.md) |
| Alguém fazendo arte, telas ou a página de um plugin | [Marca](docs/brand.pt-BR.md), [Design system](docs/design-system.pt-BR.md) |

### Referência

| Documento | O que explica |
|---|---|
| [Onde estamos](docs/status.pt-BR.md) | O que está feito, o que vem a seguir e o que espera uma decisão. Leia primeiro |
| [O que o Agentes Charm fazia](docs/charm-parity.pt-BR.md) | Cada coisa que ele fazia, onde fica no Pockon, e o que ainda falta |
| [O modelo de plugins](docs/plugin-model.pt-BR.md) | Para que serve um plugin, as permissões, quem traduz as mensagens e o que nunca entra no core |
| [Conceitos](docs/concepts.pt-BR.md) | Cada peça em detalhe, como se encaixam e a vida de um plugin, da instalação à atualização |
| [Plugins](docs/plugins.pt-BR.md) | O que é um plugin no gadget hoje, como instalar, como é carregado e o que acontece quando quebra |
| [Pacote do plugin](docs/plugin-package.pt-BR.md) | O arquivo do pacote, o manifest, capabilities, traduções e como o core instala |
| [Conectar uma plataforma](docs/connecting-a-platform.pt-BR.md) | Como uma plataforma e o plugin dela conversam: o login, os pedidos e os eventos assinados |
| [Tradutores](docs/translators.pt-BR.md) | Para uma plataforma sem nada feito para o Pockon: o plugin traz o que traduz, isolado no serviço |
| [API do core](docs/core-api.pt-BR.md) | O que o core oferece às bridges e extensions, e as regras que o código delas cumpre |
| [Idiomas](docs/languages.pt-BR.md) | Como o core, os plugins e os clients lidam com inglês e português |
| [Protocolo](docs/protocol.pt-BR.md) | As mensagens entre o gadget e o serviço |
| [Integrar um client](docs/integrating-a-client.pt-BR.md) | Passo a passo para uma plataforma que quer o próprio plugin, e a API e o MCP genéricos |
| [Design system](docs/design-system.pt-BR.md) | Cores, a fonte pixel, ícones, componentes e as telas de referência, e como são gerados |
| [O 3D do site](docs/site-3d.pt-BR.md) | Como os gadgets que giram em pockon.com são modelados, gerados e montados |
| [Página de configuração](docs/setup-page.pt-BR.md) | Wi-Fi por QR Code, a página que o gadget serve e os campos que os plugins acrescentam |
| [Serviço e painel](docs/service.pt-BR.md) | O servidor e o painel: login, como levam o design system, rodar, testar e subir |
| [Economia de energia](docs/power.pt-BR.md) | Tempo de tela, cochilar sem deixar de ser alcançado, o rádio, desligar sozinho |
| [Memória](docs/memory.pt-BR.md) | O que vai na RAM rápida e o que não vai, as verificações, e como medir |
| [Builds debug e release](docs/debug.pt-BR.md) | Controlar um gadget pelo USB (prints, toques, arrastar, botões) e o que os releases deixam de fora |
| [API: avisos e aprovações](docs/api.pt-BR.md) | Mandar avisos e aprovações de qualquer sistema, com uma chave do painel |
| [Webhooks](docs/webhooks.pt-BR.md) | Transformar em aviso o que qualquer sistema já manda, sem programar |
| [MCP](docs/mcp.pt-BR.md) | Claude Code, Gemini CLI e outros agentes: avisos, aprovações e permissões no gadget |
| [Atualização pela internet](docs/updates.pt-BR.md) | Releases por tag, como o gadget baixa, confere e volta sozinho |
| [Voz](docs/voice.pt-BR.md) | Segurar para falar: os provedores, o codec com as medidas, e como a conversa viaja |
| [Gravador](docs/recorder.pt-BR.md) | Uma conversa vira ata: no gadget, sem internet e no painel |
| [Avisos](docs/notices.pt-BR.md) | Uma fila só para tudo o que chama a pessoa, e como um plugin usa |
| [O cérebro](docs/brain.pt-BR.md) | O agente do próprio Pockon: um para todos os seus gadgets, com memória, cartões e lembretes |
| [O computador do agente](docs/computer.pt-BR.md) | Onde ele guarda arquivos e roda comandos, e o que o segura |
| [Planos de IA](docs/ai-plans.pt-BR.md) | O Assistente pensando com o plano do Claude ou do ChatGPT que você já paga |
| [Roadmap](docs/roadmap.pt-BR.md) | O que vem a seguir: telas do core, Wi-Fi por QR, atualização pela internet, limites da IA |
| [Decisões](docs/decisions.pt-BR.md) | O que foi decidido, quando e por quê |
| [Benchmarks](docs/benchmarks.pt-BR.md) | As medidas no gadget de verdade e no serviço que sustentam as decisões |
| [Esquemas](schemas/) | Os JSON Schemas dos manifests de plugin, dos arquivos de tradução e dos arquivos de placa |
| [Plugin de exemplo](plugins/dice) | Um dado: um plugin inteiro num arquivo C, para copiar |

O cabeçalho C para o código de plugin é [`gadget/include/pockon/plugin.h`](gadget/include/pockon/plugin.h).

## Organização do repositório

```
boards/       uma pasta por fabricante e modelo: pinagem, esquema, especificações (board.json)
docs/         a documentação, em inglês com a versão em português de cada arquivo
plugins/      plugins, e o exemplo para copiar
gadget/       a API em C para o código de plugin (o core vem para cá a partir do firmware do Agentes Charm)
schemas/      os JSON Schemas que todo manifest, arquivo de tradução e arquivo de placa seguem
bench/        medidas no gadget de verdade (carregar plugin, C contra Rust, rede)
prototypes/   protótipos do serviço usados para escolher a linguagem
tools/        ferramentas do repositório (conferência da documentação)
```

## Como contribuir

Contribuições são bem-vindas: placas novas, plugins para plataformas abertas, correções e documentação. Leia o
[CONTRIBUTING.pt-BR.md](CONTRIBUTING.pt-BR.md) antes; ele explica as regras que mantêm o gadget rápido para todos.
Siga o [Código de Conduta](CODE_OF_CONDUCT.md) e informe problemas de segurança como descrito no
[SECURITY.md](SECURITY.md).

## Contribuidores

Todo mundo que ajuda aparece aqui: código, documentação, placas, testes, design, ideias. Um mantenedor acrescenta
você comentando `@all-contributors please add @seu-usuario for code` no seu pull request ou issue. Quem mantém o quê
está em [MAINTAINERS.pt-BR.md](MAINTAINERS.pt-BR.md).

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/luizgustavosaraiva"><img src="https://avatars.githubusercontent.com/luizgustavosaraiva?s=80" width="80px;" alt="Luiz Gustavo Saraiva"/><br /><sub><b>Luiz Gustavo Saraiva</b></sub></a><br />💻 📖 🎨 🔌 🚧 📆</td>
    </tr>
  </tbody>
</table>
<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->
<!-- ALL-CONTRIBUTORS-LIST:END -->

## Licença

[GNU AGPL-3.0](LICENSE): use, hospede e venda, e quem entrega ou hospeda uma versão mudada para outros oferece a eles o
código. O kit de plugins usa a [Apache License 2.0](LICENSES/Apache-2.0.txt), e um plugin pode ter qualquer licença.
[Licenças](LICENSING.pt-BR.md) mostra tudo numa tabela. O nome e o logo têm [regras próprias](TRADEMARKS.pt-BR.md).
