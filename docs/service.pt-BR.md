# Serviço e painel

[English](service.md) · **Português**

O serviço do Pockon é com quem o gadget fala pela internet, e o painel é onde o dono vê e cuida dele. Ele fica em
[`service/`](../service/), neste mesmo repositório, e sobe como um container só.

O painel troca entre inglês, português do Brasil e francês no menu da conta, em **Minha conta** e na entrada. Veja [Idiomas](languages.pt-BR.md#painel).

## O que já faz

- **Um menu lateral**, que recolhe (Ctrl+B): Dispositivos, Plugins, Agentes, [Cérebro](brain.pt-BR.md), [Gravações](recorder.pt-BR.md) e IA; para desenvolvedores, MCP, API e Registros.
- **Registros:** cada chamada à [API](api.pt-BR.md) e ao [servidor MCP](mcp.pt-BR.md), quem fez, como foi e quanto demorou
  (`GET /api/calls?before=&via=&failed=1`). O que foi escrito nunca aparece. Guardados por 30 dias, no máximo 5.000 chamadas.
- **Minha conta:** nome, e-mail e senha, e sair dos outros navegadores. Trocar o e-mail pede a senha.
- **Login:** e-mail e senha. Num Pockon novo, a primeira visita cria a **conta do dono**, que pede o **código de
  instalação** (`SETUP_CODE`), para que quem achar um Pockon novo na internet antes não fique com ele. Depois dela,
  ninguém mais cria conta (um Pockon self-hosted é de uma pessoa; convidar outras vem depois). A sessão dura 30 dias.
- **Gadgets:** o painel lista os gadgets do dono com bateria, Wi-Fi, versão e se estão online, e adiciona, renomeia e
  remove.
- **Encontrar o gadget:** um botão no painel faz o gadget tocar no volume máximo até alguém achar (veja abaixo).

- **IA:** um modelo, quem transcreve (o seu próprio servidor, desde o começo) e, se quiser, uma voz, cada um com a sua chave, e um teste. Veja
  [Voz](voice.pt-BR.md).
- **Atualizações:** o serviço lê a release mais nova do projeto no GitHub e oferece a cada gadget. O painel mostra a
  versão nova com um botão **Atualizar**. Veja [Atualização pela internet](updates.pt-BR.md).

## Ligando um gadget

1. O gadget **se registra sozinho** na primeira vez que está na internet: `POST /api/device/register` dá a ele uma
   chave (token), que ele guarda (o serviço guarda só o hash dela).
2. No gadget, **Ajustes › Painel** mostra um **QR Code e seis números**, como uma TV. O código vale por 10 minutos; o gadget pega outro
   quando falta menos de um minuto, e cada vez que essa tela abre.
3. O QR Code abre `<painel>/g/<código>` no celular. Depois do login, a página mostra qual placa está esperando e os números, e
   **Ligar à minha conta** liga. Nada é ligado sem esse toque, então um link mandado por alguém não faz nada sozinho.
   **Adicionar gadget** recebe os mesmos números digitados. Em até 5 segundos o gadget sabe que tem dono.

A página pergunta em `POST /api/devices/pair/look {"code"}`, que responde `{"board"}`, e liga com `POST /api/devices/pair {"code", "name"?}`.

Um código errado é recusado com o motivo; dez códigos errados em 10 minutos bloqueiam novas tentativas por um tempo,
então não dá para adivinhar. **Remover da conta** libera o gadget: ele continua funcionando e mostra um código novo
quando pedirem.

### A API do gadget

| Chamada | Corpo | Resposta |
|---|---|---|
| `POST /api/device/register` | `{"board", "version", "model"?, "language"?}` | `201 {"id", "token", "statusEvery"}` |
| `POST /api/device/status` com `Authorization: Bearer <token>` | `{"version", "language"?, "battery", "charging", "ssid", "rssi", "ip", "wantCode", "wait"?, "ringing"?, "found"?, "talks"?, "event"?, "works"?, "stop"?, "order"?}` | `{"paired", "owner"?, "name"?, "code"?, "codeExpiresIn"?, "find"?, "voice"?, "event"?, "works"?, "order"?, "statusEvery"}` |
| `POST /api/device/plugin/<id>` com o mesmo token | o que o plugin manda, até 2048 bytes | a resposta da plataforma dele, ou o motivo em palavras: veja [Conectar uma plataforma](connecting-a-platform.pt-BR.md) |
| `POST /api/device/read?id=<aviso>` com o mesmo token | | o resultado inteiro de um trabalho, como uma conversa responde |
| `POST /api/device/day` com o mesmo token | | a agenda, as listas e as notas do dono, uma linha para cada e um tab entre as partes; `day` no status leva a etiqueta delas e o que foi feito ali |
| `POST /api/device/read?note=<id>` com o mesmo token | | uma nota, como uma conversa responde |
| `POST /api/device/talk` com o mesmo token | a voz da pessoa | a resposta, escrita e falada: veja [Voz](voice.pt-BR.md#como-funciona) |
| `POST /api/device/hear` com o mesmo token | a voz da pessoa, para um plugin | só as palavras: nenhum cérebro roda |
| `POST /api/device/say` com o mesmo token; `?as=plugin/quem` para um dos que falam | um texto, de até 1500 caracteres | ele falado, como a resposta de uma conversa |

`wait` (até 25 segundos) segura a resposta até haver novidade. `ringing` é o pedido de encontrar pelo qual o gadget
está tocando, para um pedido em espera só responder quando isso mudar. `found: {"id", "how"}` avisa que alguém parou
o som no gadget (`how`: `touch`, `button` ou `timeout`). `find: {"id", "by"}` pede para tocar.
`event` é o último evento de uma plataforma que um plugin pegou, ou `""`; a resposta traz o próximo, `{"id", "plugin", "data"}`. Um
firmware que não o manda não recebe nenhum.

`works` é a marca dos trabalhos que o gadget mostra, ou `""`; a resposta traz `{"tag", "list": [{"id", "title", "doing"}]}`, e `stop` é o
que a pessoa parou. `order`, na resposta, é algo que o [cérebro](brain.pt-BR.md#no-gadget) pede: `{"id", "do": "volume" ou "brightness",
"to" ou "by"}`, `{"id", "do": "timer", "stopwatch" ou "pomodoro", "act": "look", "start", "pause", "resume" ou "stop", "seconds"?}` ou
`{"id", "do": "open", "app"}`. O gadget faz uma vez só e avisa em `order: {"id", "ok", "now"?, "state"?}`. Num aviso, `quiet` pede sem som
e sem acender, e `whole` diz que há mais para ler.

O gadget manda o estado a cada `statusEvery` segundos (60), a cada 5 segundos com a tela Painel aberta, e só pede
código (`wantCode`) nessa tela. Um `401` quer dizer que o serviço não conhece mais o gadget: ele se registra de novo.
Um gadget com dono deixa um pedido em espera (veja [Encontrando um gadget](#encontrando-um-gadget)). Um gadget sem
notícias há 2,5 minutos aparece offline. O endereço do serviço pode vir no firmware (`SERVICE_URL`, vazio
no que é publicado, pois cada pessoa tem o próprio painel: decisão 138); o campo "Endereço do painel" da
[página de configuração](setup-page.pt-BR.md#o-endereço-do-painel) o substitui (NVS `pockon`/`server`).

## Encontrando um gadget

**Tocar para encontrar**, no card de um gadget, faz ele tocar alto, no volume máximo mesmo no mudo, em cerca de um
segundo. A tela dele abre por cima de qualquer outra e diz quem está procurando e como parar. Ele para de qualquer
um destes jeitos, e o painel diz qual foi:

| Como | O painel mostra |
|---|---|
| Um toque na tela | Alguém tocou na tela do gadget |
| Um botão | Alguém apertou um botão do gadget |
| **Parar** no painel | Você parou pelo painel |
| 2 minutos | Tocou por 2 minutos e parou sozinho |

Um gadget offline não toca, e o painel diz por quê: um pedido que ele não ouviu faria ele tocar de surpresa depois.
Um pedido que ninguém ouviu deixa de valer em 2,5 minutos.

**Como chega na hora.** Um gadget com dono deixa um pedido de estado aberto no serviço (`"wait": 20`): o serviço
responde quando há novidade, ou depois de 20 segundos sem nada. Assim o painel chega ao gadget em menos de um
segundo, sem conexão mantida à mão e sem perguntar a cada segundo. Enquanto toca, o gadget pergunta a cada 2
segundos, então parar de um lado aparece do outro em até 2 segundos. Os pedidos em espera ficam na memória do
serviço: ele roda num processo só (mais de um precisaria de um aviso compartilhado, como o `LISTEN`/`NOTIFY` do
Postgres).

| Chamada (painel, com sessão) | Resposta |
|---|---|
| `POST /api/devices/:id/find` | `{"device"}` com `find: {"ringing": true, "since"}`; `409 OFFLINE` se offline |
| `DELETE /api/devices/:id/find` | `{"device"}` com `find: {"ringing": false, "endedHow": "dashboard", "endedAt"}` |

## Plugins

O porquê de cada passo está em [Plugins](plugins.pt-BR.md#instalar-pelo-painel). Uma resposta de estado pode trazer uma coisa a
fazer: `"plugin": {"id", "do": "install", "plugin", "name", "size", "sha256", "allowed"}`, ou `"do": "remove"`. Ela vem de novo
até o gadget dizer como foi, então reiniciar no meio não perde nada.

| Chamada (gadget, com o token dele) | O que faz |
|---|---|
| `POST /api/device/plugins` | Os plugins que ele tem, o espaço livre, o chip e a versão da API, sempre que isso muda. Com `"done": {"id", "ok", "why"?}` depois de algo pedido |
| `GET /api/device/plugins/:id` | O pacote de algo que pediram para ele instalar; qualquer outro é um 404 |

| Chamada (painel, com sessão) | O que faz |
|---|---|
| `GET /api/plugins` | Os pacotes conhecidos, e os plugins e pedidos de cada gadget. As chamadas abaixo respondem o mesmo |
| `POST /api/plugins` (o arquivo) | Acrescenta um pacote seu, ou a versão nova dele; `400 NOT_A_PACKAGE`, `413 TOO_BIG` |
| `POST /api/plugins/link` `{"link"}` | Acrescenta os plugins da release de um repositório do GitHub; `400 BAD_LINK` diz por que não deu |
| `DELETE /api/plugins/:id` | Tira um pacote seu do painel; os gadgets ficam com ele |
| `POST /api/plugins/:id/install` `{"gadgets": [ids]}` | Pede a instalação; `409 DOES_NOT_FIT` diz por que não dá |
| `PUT /api/plugins/settings/:plugin` `{"server"}` | O servidor da pessoa para a plataforma do plugin, quando o pacote permite; vazio volta ao do pacote |
| `GET /api/plugins/:id/pictures/:name` | Uma imagem que a loja mostra, de dentro do pacote. Nunca vai para um gadget |
| `DELETE /api/plugins/on/:gadget/:plugin` | Pede ao gadget para remover |
| `DELETE /api/plugins/jobs/:gadget/:plugin` | Desiste de um pedido, ou dispensa um que falhou |

Os pacotes vêm de dois lugares, e cada plugin aparece uma vez, na versão mais nova:

- **A loja**, a release `store` do repositório em `RELEASES_API`, lida a cada `RELEASES_EVERY_S`
  ([como ela é preenchida](publishing-a-plugin.pt-BR.md#opção-1-a-loja)). O `/api/health` diz quantos ela tem e o que deu errado, e se o computador do agente responde (`computer`: `ok`, `silent`, `key` quando as duas chaves são diferentes, ou `null` sem um).
- [`service/server/library`](../service/server/library), que vem com o serviço e funciona sem o GitHub.

## Como é feito

| Parte | O quê | Onde |
|---|---|---|
| `service/server` | [Hono](https://hono.dev) no [Bun](https://bun.sh): a API, o login ([better-auth](https://better-auth.com)) e o banco ([Drizzle ORM](https://orm.drizzle.team) no Postgres, pelo driver de Postgres do próprio Bun) | um processo |
| `service/web` | O painel: React, [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com), [React Router](https://reactrouter.com) (`src/router.tsx`) e [TanStack Query](https://tanstack.com/query) (`src/lib/queries.ts`) | vira arquivos que o servidor entrega |
| `site/` (depois) | A landing page, estática, para o pockon.io | deploy próprio |

Painel e landing page ficam separados: a landing não precisa de login nem de banco e pode mudar ou cair sem afetar o
app. Os dois usam o mesmo design system.

**Endereços.** Hoje o serviço roda em `pockon.cubo.company`. Quando o pockon.io existir, o app vai para
`app.pockon.io` e a landing page fica com `pockon.io`: só muda o `PUBLIC_URL`.

## O design system na web

O painel se parece com o gadget porque sai das mesmas fontes ([design system](design-system.pt-BR.md)).
`python3 design/dashboard.py` gera, a partir de `design/`:

- `service/web/src/design/theme.css`: a paleta como cores do Tailwind (`bg-graphite`, `text-silver`…) e como as
  variáveis do shadcn (`primary` é o amarelo, `card` o grafite, `destructive` o vermelho), um tema escuro como no
  gadget, cantos em 0 e os **cantos de pixel** como os utilitários `notch` e `notch-sm`;
- `service/web/src/design/pixel.json`: os glifos da Pockon Pixel, os ícones e o logo como linhas de pontos,
  desenhados por `<PixelText>`, `<PixelIcon>` e `<Logo>` (`src/components/pixel.tsx`);
- `service/web/public/favicon.svg`: o logo.

Mude os tokens em `design/`, nunca esses arquivos: o CI confere se batem. Os componentes do shadcn em
`src/components/ui` foram ajustados ao sistema: cantos de pixel, o foco desenhado por dentro (um anel por fora seria
cortado pelos cantos), botões de 40 px e campos de 44 px. Adicione componentes novos com
`bunx shadcn@latest add <nome>` **sem `--overwrite`**: ele desfaria esses ajustes nos arquivos que já existem. Títulos em Pockon Pixel, texto em Inter.

## Rodando no seu computador

Precisa do [Bun](https://bun.sh) 1.5 e de um Postgres. Com Docker, um descartável:

```sh
docker run -d --name pockon-pg -e POSTGRES_PASSWORD=proto -e POSTGRES_DB=pockon -p 127.0.0.1:55432:5432 postgres:18
cd service
bun install
bun run dev:server   # a API em http://localhost:3000; as migrações rodam ao iniciar
bun run dev:web      # o painel em http://localhost:5173, mandando /api para o servidor
```

Sem configuração, o servidor usa o banco acima e um segredo só de desenvolvimento. `bun run build` constrói o painel;
depois `bun run start` o serve em http://localhost:3000.

**Testes:** `cd service/server && bun run test`. Rodam num Postgres de verdade, quatro arquivos por
vez, cada um num banco recriado do zero (`TEST_DATABASE_URL` escolhe o servidor). Cobrem a primeira conta do dono, a recusa de uma segunda, o código de
instalação, senha curta e errada, sair e entrar de novo, e as rotas. O CI também confere os tipos, se as migrações batem com o esquema,
se os arquivos do design estão em dia, e constrói o container.

**Os testes do painel:** `cd service/web && bun test`. Eles abrem as telas de verdade numa página feita de código e
passam pelo menu inteiro.

**Mudando o banco:** edite `server/src/db/schema.ts`, rode `bun run db:generate` em `service/server` e faça commit do
arquivo novo em `server/drizzle/`. O servidor aplica as migrações pendentes ao iniciar.

## Configuração

| Variável | Obrigatória | O quê |
|---|---|---|
| `PUBLIC_URL` | em produção | Onde as pessoas abrem o painel, ex.: `https://pockon.cubo.company`. Os cookies do login são feitos para ele. |
| `DATABASE_URL` | em produção | `postgres://usuario:senha@host:5432/banco`. A senha pode vir separada, em `DATABASE_PASSWORD` |
| `BETTER_AUTH_SECRET` | em produção | Assina as sessões e cifra as chaves de [IA](voice.pt-BR.md). Gere com `openssl rand -base64 32`; guarde em segredo, e sempre o mesmo. |
| `COMPUTER_KEY`, `COMPUTER_URL` | não | O [computador do agente](computer.pt-BR.md): a chave que ele divide com o serviço (ou o arquivo `/run/secrets/computer_key`), e onde a porta dele responde. Sem a chave, o agente não tem arquivos nem comandos |
| `SETUP_CODE` | em produção | Pedido na criação da conta do dono. Qualquer texto, ex.: `openssl rand -hex 8`. Sem uso depois que o dono existe. |
| `PORT` | não | Padrão 3000. |
| `LIBRARY_DIR` | não | Os plugins que vêm com o serviço. O contêiner define. |
| `PLANS_DIR` | não | Onde os [planos de IA](ai-plans.pt-BR.md) guardam a entrada. O contêiner usa `/data/plans`: monte um volume em `/data`. |
| `RELEASES_API` | não | De onde as releases são lidas: o endereço da API de um repositório no GitHub. Padrão: o deste projeto. |
| `RELEASES_EVERY_S` | não | De quanto em quanto tempo, em segundos. Padrão 600. |
| `INCLUDED_…` | não | O que já vem pronto para quem usa este Pockon, com chaves suas: [a lista](voice.pt-BR.md#incluído-para-todos). |

Veja [`service/.env.example`](../service/.env.example).

## Subindo

O container é construído a partir de `service/` (`docker build -t pockon-service service/`). O servidor vira um
arquivo só, então a imagem não leva `node_modules`. No Dokploy:

1. Uma aplicação deste repositório do GitHub, branch `main`, tipo Dockerfile, caminho `/service`.
2. Um banco Postgres no mesmo projeto; o endereço interno dele vai no `DATABASE_URL`.
3. As quatro configurações acima, e o domínio com HTTPS, porta 3000 do container.
4. Deploy automático ligado: cada push no `main` reconstrói e reinicia o serviço. Uma migração que falha impede o
   início, e a versão antiga continua rodando.

O serviço confia no `X-Forwarded-For` para contar as tentativas de login por visitante: ele só pode ser alcançado
pelo proxy (Traefik no Dokploy), como já é por padrão.
