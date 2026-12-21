# Serviço e painel

[English](service.md) · **Português**

O serviço do Pockon é com quem o gadget fala pela internet, e o painel é onde o dono vê e cuida dele. Ele fica em
[`service/`](../service/), neste mesmo repositório, e sobe como um container só.

## O que já faz

- **Login:** e-mail e senha. Num Pockon novo, a primeira visita cria a **conta do dono**, que pede o **código de
  instalação** (`SETUP_CODE`), para que quem achar um Pockon novo na internet antes não fique com ele. Depois dela,
  ninguém mais cria conta (um Pockon self-hosted é de uma pessoa; convidar outras vem depois). A sessão dura 30 dias.
- **Painel:** a tela inicial, onde os gadgets da pessoa vão aparecer.

A seguir, nesta ordem ([roadmap](roadmap.pt-BR.md)): ligar um gadget à conta com um código mostrado na tela dele, o
estado do gadget no painel e depois as atualizações pela internet (OTA).

## Como é feito

| Parte | O quê | Onde |
|---|---|---|
| `service/server` | [Hono](https://hono.dev) no [Bun](https://bun.sh): a API, o login ([better-auth](https://better-auth.com)) e o banco ([Drizzle ORM](https://orm.drizzle.team) no Postgres, pelo driver de Postgres do próprio Bun) | um processo |
| `service/web` | O painel: React, [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com) e [shadcn/ui](https://ui.shadcn.com) | vira arquivos que o servidor entrega |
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
cortado pelos cantos), botões de 40 px e campos de 44 px. Títulos em Pockon Pixel, texto em Inter.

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

**Testes:** `cd service/server && bun test`. Rodam num Postgres de verdade, num banco `pockon_test` recriado do zero a
cada vez (`TEST_DATABASE_URL` escolhe o servidor). Cobrem a primeira conta do dono, a recusa de uma segunda, o código de
instalação, senha curta e errada, sair e entrar de novo, e as rotas. O CI também confere os tipos, se as migrações batem com o esquema,
se os arquivos do design estão em dia, e constrói o container.

**Mudando o banco:** edite `server/src/db/schema.ts`, rode `bun run db:generate` em `service/server` e faça commit do
arquivo novo em `server/drizzle/`. O servidor aplica as migrações pendentes ao iniciar.

## Configuração

| Variável | Obrigatória | O quê |
|---|---|---|
| `PUBLIC_URL` | em produção | Onde as pessoas abrem o painel, ex.: `https://pockon.cubo.company`. Os cookies do login são feitos para ele. |
| `DATABASE_URL` | em produção | `postgres://usuario:senha@host:5432/banco` |
| `BETTER_AUTH_SECRET` | em produção | Assina as sessões. Gere com `openssl rand -base64 32`; guarde em segredo. |
| `SETUP_CODE` | em produção | Pedido na criação da conta do dono. Qualquer texto, ex.: `openssl rand -hex 6`. Sem uso depois que o dono existe. |
| `PORT` | não | Padrão 3000. |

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
