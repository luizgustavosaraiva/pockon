# Protocolo entre o gadget e o serviço

[English](protocol.md) · **Português**

O Pockon mantém o protocolo do Agentes Charm (WebSocket, JSON para controle, Opus para áudio) e acrescenta quatro
coisas: versão negociada, o idioma do gadget, um canal por client e a instalação de plugins. Este documento lista o
que existe hoje e como cada mensagem se divide entre o core e os clients.

Estado: rascunho da versão 2 do protocolo. A versão 1 é a do Charm 0.27.x (`core/link.c`).

## Regras gerais

- **Uma conexão WebSocket** por gadget, com TLS quando o serviço tem certificado público. Sem ele (rede de casa), o
  gadget guarda a impressão digital do certificado no pareamento e só aceita aquele servidor.
- **Mensagens de texto** são objetos JSON com `type`. Quem recebe ignora tipos e campos que não conhece: é o que
  deixa core, serviço e plugins evoluírem em tempos diferentes.
- **Mensagens binárias** levam o que é pesado ou frequente: áudio, pedaços de gravação, arquivos e dados binários de
  plugin. Na versão 2, todo quadro binário começa com um byte de canal (abaixo).
- **Versão:** o `hello` diz quais versões o gadget fala e o `ready` diz a escolhida. Se o serviço não fala nenhuma,
  manda `error` com o motivo e o gadget mostra na tela o que atualizar.
- **Idioma:** texto para pessoas (avisos, títulos de aprovação, motivos de falha) vai sempre no idioma do gadget.
  Veja [Idiomas](languages.pt-BR.md).

## Abertura

```
gadget  → { "type": "hello", "proto": 2, "core": "0.1.0", "api": "0.2", "chip": "esp32s3",
            "board": "waveshare-154", "language": "pt-BR",
            "plugins": [{ "id": "agentes-chat", "version": "0.1.0" }, { "id": "band", "version": "1.0.0" }],
            "capabilities": ["voice.talk@1", "notice.show@1", "band.heart_rate@1"],
            "active": "agentes-chat", "free_flash_kb": 5120 }
serviço → { "type": "ready", "proto": 2, "tz": "America/Sao_Paulo", "listen": ["opus"],
            "clients": [{ "id": "agentes-chat", "ch": 1, "online": true }] }
```

`clients[].ch` é o número do canal binário daquele client nesta conexão. O gadget manda `capabilities` para a metade
do client saber o que o gadget faz antes de pedir.

## Canais binários (versão 2)

| Primeiro byte | Conteúdo | Sentido |
|---|---|---|
| `0x01` | fala da pessoa, um pacote Opus de 40 ms (ou PCM16 16 kHz sem `opus` em `listen`) | gadget → serviço |
| `0x02` | fala da resposta, em fluxo | serviço → gadget |
| `0x03` | pedaço de gravação, ou de fala guardada sem rede | gadget → serviço |
| `0x04` | pedaço de arquivo (pacote de plugin, atualização do core) | serviço → gadget |
| `0x10` a `0x1F` | dados binários do client do canal `ch` | os dois |

## Mensagens do core

Estas continuam no core, com os nomes de hoje. Algumas ganham `client` e `target`, porque o alvo de uma fala agora
vem da bridge ativa.

| Grupo | Mensagens (versão 1) | Na versão 2 |
|---|---|---|
| Sessão | `hello`, `ready`, `error`, `status`, `stats`, `prefs`, `screen` | iguais, mais `proto`, `language`, `plugins`, `capabilities`, `clients` |
| Fala | `talk.start`, `talk.begin`, `talk.end`, `talk.cancel`, `talk.interrupt`, `heard`, `reply`, `reply.end`, `failed`, `last`, `sent` | `talk.start` leva `client` e `target`; `reply`, `failed` e `last` levam `client` |
| Ligação | `call.start`, `call.ready`, `call.end` | `call.start` leva `client` e `target` |
| Avisos | `notice`, `notice.seen` | `notice` leva `client`, para o core mostrar avisos de clients inativos |
| Lembretes | `reminder`, `reminder.answer` | iguais |
| Gravação | `rec.state`, `rec.done`, `sent` com `rec` e `seq` | iguais |
| Telas de agente | `view`, `view.close`, `view.done` | iguais; servem também ao client genérico de API e MCP |
| Anotar | `note` | leva `client` |
| Atualização do core | `offer`, `update`, `update.status` | iguais |
| Achar o gadget | `find`, `find.stop`, `find.status` | iguais |
| Eventos de uso | `event` | iguais |

## Mensagens que passam para o client

Estas são do agentes.chat e saem do core: viajam no canal do client e são lidas pela bridge dele.

| Versão 1 | O que é | Na versão 2 |
|---|---|---|
| `agents` | a lista de agentes, com nome e aparência | `client` / `agents` |
| `agent` | o agente está pensando ou digitando | `client` / `agent.state` |
| `work` | o agente está trabalhando numa tarefa | `client` / `work` |
| `decision`, `decided`, `decide` | pedido de aprovação, decisão e resposta | `client` / `approval.*` |
| `select` | a pessoa escolheu um agente | `client` / `select` |

O envelope do canal do client em JSON:

```
{ "type": "client", "client": "agentes-chat", "data": { "type": "approval.request", ... } }
```

O core não lê `data`: entrega à bridge daquele client em `PK_EV_MESSAGE`. Se o client não estiver ativo, o serviço não
manda nada pelo canal dele; o que precisa chegar mesmo assim vai como `notice` do core.

## Instalação de plugins

```
serviço → { "type": "plugin.offer", "id": "tucano", "version": "0.2.0", "chip": "esp32s3",
            "size": 412000, "sha256": "…", "sources": ["https://…/nosso", "https://…/plataforma"] }
gadget  → { "type": "plugin.get", "id": "tucano", "version": "0.2.0" }
gadget  → { "type": "plugin.status", "id": "tucano",
            "state": "receiving" | "verifying" | "installed" | "committed" | "failed",
            "reason": "missing capability band.heart_rate@1" }
```

- O gadget baixa de `sources` em ordem, por HTTPS, ou recebe pelo canal `0x04` quando não alcança nenhuma.
- A assinatura é conferida venha o arquivo de onde vier. Se algo falhar, a versão anterior continua e a tela diz o
  motivo. O `reason` é em inglês, para os registros do serviço; o gadget mostra o próprio texto traduzido.
- Instalar pelo site de instalação (USB) grava o mesmo pacote direto.

## Pendências deste rascunho

- Medir no gadget o custo de ler o JSON de controle (a bancada já lê no core com cJSON).
- Definir as mensagens `approval.*` junto com a interface do client ([Integrar um client](integrating-a-client.pt-BR.md)).
- Decidir se a versão 2 continua compatível com o servidor do lab do Charm ou só com o serviço do Pockon.
