# Integrar um client

[English](integrating-a-client.md) · **Português**

> As regras estão em [O modelo de plugins](plugin-model.pt-BR.md). Onde esta página for diferente, vale aquela.

Um client é uma plataforma que quer usar o gadget: agentes.chat, tucano.sh, OpenBot. Este guia é para quem escreve
essa integração. Um client tem duas metades que moram numa pasta do repositório: o **plugin**, que roda no gadget, e
a **metade do client**, que roda no serviço e fala com a API da plataforma. Os termos estão em
[Conceitos](concepts.pt-BR.md).

> Os plugins já rodam no gadget ([Plugins](plugins.pt-BR.md)); a parte que fala com o serviço, abaixo, ainda não existe.
> O plugin do agentes.chat vem primeiro e a define.

Estado: rascunho. O serviço é em TypeScript (Bun); a interface abaixo é o contrato a implementar.

## Antes de começar

- A plataforma tem de ser aberta: quando faltar algo, tem de ser possível abrir um pull request nela.
- Se o seu agente só precisa avisar, pedir aprovação, fazer uma pergunta ou mostrar uma tela, você não precisa de um
  client: use a [API e o MCP genéricos](#client-genérico-api-e-mcp).

## Passo a passo

1. **Crie a pasta** `clients/<id>/` (formato abaixo). O `<id>` é minúsculo, com hífens, e é o mesmo no manifest, na
   metade do client e no nome do pacote.
2. **Escreva a metade do client** em `service/`, implementando `PockonClient`: conectar a conta da pessoa, listar
   agentes, mandar o que a pessoa diz, trazer respostas, avisos e aprovações.
3. **Escreva a bridge** em `plugin/bridge/`, em C ou Rust, usando o
   [`plugin.h`](../gadget/include/pockon/plugin.h): as telas e o comportamento da sua plataforma no gadget. Siga as
   regras da [API do core](core-api.pt-BR.md).
4. **Acrescente extensions** em `plugin/extensions/` só se precisar de uma capability que o core não tem.
5. **Acrescente assets** (imagens, animações, vídeos curtos em H.264, sons) em `plugin/assets/`.
6. **Escreva as traduções** em `plugin/translations/en.json` e `pt-BR.json`, com as mesmas chaves
   ([Idiomas](languages.pt-BR.md)).
7. **Preencha o manifest** (`plugin/manifest.json`): o que o plugin oferece e exige
   ([Pacote do plugin](plugin-package.pt-BR.md)).
8. **Empacote** com `pockon pack plugin/`, que compila o código, confere as traduções e grava `<id>.pockon`.
9. **Teste** no simulador em todas as placas e perfis de teste, e depois num gadget de verdade no modo
   desenvolvedor. O plugin tem de passar no mesmo teste de desempenho do core: nada pior que o firmware de
   referência.
10. **Abra um pull request.** Depois do merge, o pacote é assinado com a chave do projeto e oferecido aos gadgets. A
    plataforma também pode servir o mesmo arquivo assinado dos próprios servidores.

## Pasta de um client

```
clients/agentes-chat/
├── client.json        id, nome, versão, API mínima do core, o que a plataforma suporta
├── service/           a metade do client (implementa PockonClient)
├── plugin/
│   ├── manifest.json
│   ├── bridge/
│   ├── extensions/
│   ├── assets/
│   └── translations/
└── README.md          como conectar a conta da plataforma e o que funciona
```

## O que o serviço oferece à metade do client

```ts
interface ClientContext {
  account: { id: string; language: "en" | "pt-BR"; timezone: string }
  secrets: SecretStore          // tokens da plataforma, cifrados com chave fora do banco
  store: KeyValue               // estado do client por conta
  http: typeof fetch            // com tempo limite e registro
  log: Logger
  schedule(at: Date, job: string, data: unknown): Promise<void>   // sobrevive a reinício
  toBridge(gadgetId: string, message: unknown | Uint8Array): Promise<boolean>  // o canal do client
  notice(gadgetId: string, n: { from: string; title: string; text: string; urgent?: boolean }): Promise<void>
}
```

`account.language` é o idioma do gadget. Tudo o que a metade do client manda para a pessoa ler tem de estar nele.

## O que a metade do client implementa

```ts
interface PockonClient {
  id: string                    // "agentes-chat"
  supports: {
    agents: boolean             // lista agentes com nome e avatar
    voiceReplies: boolean       // as respostas podem ser faladas
    streaming: boolean          // as respostas chegam em pedaços
    approvals: boolean          // a plataforma pede aprovações com opções
    notices: boolean            // a plataforma manda avisos sem a pessoa perguntar
  }

  // A conta da pessoa na plataforma
  connect(ctx: ClientContext, input: ConnectInput): Promise<void>      // token colado, OAuth, convite
  disconnect(ctx: ClientContext): Promise<void>

  // O que o gadget mostra e pede
  agents(ctx: ClientContext): Promise<Agent[]>
  say(ctx: ClientContext, u: Utterance): Promise<void>                 // fala ou texto da pessoa para um alvo
  decide(ctx: ClientContext, d: { approvalId: string; optionId: string }): Promise<void>

  // O que chega da plataforma
  start(ctx: ClientContext, sink: ClientSink): Promise<() => void>     // webhook, stream ou sondagem
  webhook?(ctx: ClientContext, req: Request): Promise<Response>        // entrada assinada da plataforma

  // Mensagens que a bridge manda pelo canal do client
  fromBridge?(ctx: ClientContext, gadgetId: string, message: unknown | Uint8Array): Promise<void>
}

interface Agent { id: string; name: string; avatarUrl?: string; look?: unknown }   // look: o que a bridge entende
interface Utterance { gadgetId: string; target: string; text: string; via: "pockon"; replyAs: "voice" | "text" }

interface ClientSink {
  reply(r: { gadgetId?: string; target: string; text: string; done: boolean }): void   // em pedaços com streaming
  state(s: { target: string; state: "idle" | "thinking" | "typing" | "working"; title?: string }): void
  approval(a: { id: string; target: string; title: string; detail?: string;
                options: { id: string; label: string; tone?: "yes" | "no" | "neutral" }[] }): void
  resolved(r: { id: string; optionId?: string; by: "pockon" | "platform"; text?: string }): void
  notice(n: { target: string; title: string; text: string; urgent?: boolean }): void
  failed(f: { target: string; title: string; text: string }): void    // o motivo, nas palavras da plataforma
}
```

O serviço transforma o que chega no `ClientSink` em mensagens do core (fala, avisos) e do canal do client
(aprovações, estado), para a bridge ativa em cada gadget.

## O client do agentes.chat

Usa só o que o agentes.chat oficial oferece hoje:

| Precisa | Como faz no agentes.chat oficial | Situação |
|---|---|---|
| conectar a conta | um app de integração com token `agi_` | a conferir |
| listar agentes | a API do app de integração | a conferir |
| falar com um agente | postar como o app numa conversa | a conferir; aparece como o app, não como a pessoa |
| receber respostas | o webhook assinado do app | a conferir |
| ferramentas do gadget para o agente | o `/mcp` do Pockon cadastrado como conector | a conferir |
| decidir aprovações | não existe hoje | PR pequeno de interface de dispositivo |

## Client genérico: API e MCP

Para qualquer agente, script ou automação, sem ninguém escrever um client. O token é por conta (`pk_…`), criado no
painel. O texto mandado aqui aparece como veio, então mande no idioma do gadget (`GET /api/v1/gadgets` informa).

| Ação | API (`/api/v1`) | Ferramenta MCP |
|---|---|---|
| avisar | `POST /notify` `{title, text, urgent?}` | `pockon_notify` |
| pedir aprovação | `POST /ask` `{title, detail?, options[], timeoutSec?}` → espera a escolha | `pockon_ask` |
| fazer uma pergunta por voz | `POST /question` `{text}` → a resposta transcrita | `pockon_question` |
| mostrar uma tela | `POST /views` `{kind: list, card, steps, timers, ...}` | `pockon_show` |
| criar um lembrete | `POST /reminders` `{text, at?, place?}` | `pockon_reminder` |

O `/ask` espera a resposta (até `timeoutSec`) ou devolve um id para consultar depois; a resposta é a opção tocada ou
`timeout`.

Exemplo com o Claude Code: com o MCP do Pockon ligado, o agente chama `pockon_notify` quando termina ou trava, e um
gancho de permissão chama `POST /ask` com o comando e as opções, espera o toque no gadget e devolve permitir ou negar.

## Regras para aceitar um client

1. A plataforma é aberta o bastante para aceitar pull requests quando faltar algo.
2. `supports` declara só o que funciona de verdade; a bridge não mostra o resto.
3. Tokens só no `SecretStore`, nunca em registros.
4. O plugin traz todos os idiomas que o core suporta.
5. O plugin passa no mesmo teste de desempenho do core (nada pior que o firmware de referência).
6. Código, comentários e registros em inglês.
