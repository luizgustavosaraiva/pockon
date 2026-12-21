# Service and dashboard

**English** · [Português](service.pt-BR.md)

The Pockon service is what a gadget talks to over the internet, and the dashboard where its owner sees and manages
it. It lives in [`service/`](../service/), in this same repository, and ships as one container.

## What it does today

- **Login:** e-mail and password. On a new Pockon the first visit makes the **owner's account**, which asks for the
  **setup code** (`SETUP_CODE`), so whoever finds a new Pockon on the internet first can't take it. After it, nobody
  else can make an account (a self-hosted Pockon belongs to one person; inviting others comes later). Sessions last 30 days.
- **Dashboard:** the start screen, where the person's gadgets will be listed.

Next, in this order ([roadmap](roadmap.md)): linking a gadget to the account with a code shown on its screen, the
gadget's status in the dashboard, then updates over the internet (OTA).

## How it is made

| Part | What | Where |
|---|---|---|
| `service/server` | [Hono](https://hono.dev) on [Bun](https://bun.sh): the API, the login ([better-auth](https://better-auth.com)) and the database ([Drizzle ORM](https://orm.drizzle.team) on Postgres, through Bun's own Postgres driver) | one process |
| `service/web` | The dashboard: React, [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com) and [shadcn/ui](https://ui.shadcn.com) | built to files the server hands out |
| `site/` (later) | The landing page, static, for pockon.io | its own deploy |

The dashboard and the landing page are kept apart: the landing page needs no login or database and can change or go
down without touching the app. Both use the same design system.

**Addresses.** Today the service runs at `pockon.cubo.company`. When pockon.io exists, the app moves to
`app.pockon.io` and the landing page takes `pockon.io`: only `PUBLIC_URL` changes.

## The design system on the web

The dashboard looks like the gadget because it is made from the same sources ([design system](design-system.md)).
`python3 design/dashboard.py` writes, from `design/`:

- `service/web/src/design/theme.css`: the palette as Tailwind colors (`bg-graphite`, `text-silver`…) and as shadcn's
  variables (`primary` is the yellow, `card` the graphite, `destructive` the red), one dark theme as on the gadget,
  corners at 0 and the **pixel corners** as the `notch` and `notch-sm` utilities;
- `service/web/src/design/pixel.json`: the Pockon Pixel glyphs, the icons and the logo as rows of dots, drawn by
  `<PixelText>`, `<PixelIcon>` and `<Logo>` (`src/components/pixel.tsx`);
- `service/web/public/favicon.svg`: the logo.

Change the tokens in `design/`, never these files: CI checks that they match. The shadcn components in
`src/components/ui` were adjusted to the system: pixel corners, the focus drawn inside the shape (a ring outside
would be cut by the corners), 40 px buttons and 44 px fields. Titles are in Pockon Pixel, text in Inter.

## Running it on your computer

You need [Bun](https://bun.sh) 1.5 and a Postgres. With Docker, a throwaway one:

```sh
docker run -d --name pockon-pg -e POSTGRES_PASSWORD=proto -e POSTGRES_DB=pockon -p 127.0.0.1:55432:5432 postgres:18
cd service
bun install
bun run dev:server   # the API on http://localhost:3000, migrations run at start
bun run dev:web      # the dashboard on http://localhost:5173, sending /api to the server
```

Without settings, the server uses the database above and a development-only secret. `bun run build` builds the
dashboard; then `bun run start` serves it from http://localhost:3000.

**Tests:** `cd service/server && bun test`. They run against a real Postgres, in a database `pockon_test` made again
from nothing on every run (`TEST_DATABASE_URL` picks the server). They cover the owner's first account, the refusal of
a second one, the setup code, a short and a wrong password, signing out and in again, and the routes. CI also checks the types, that
the migrations match the schema, that the design files are current, and builds the container.

**Changing the database:** edit `server/src/db/schema.ts`, run `bun run db:generate` in `service/server` and commit
the new file in `server/drizzle/`. The server applies pending migrations when it starts.

## Settings

| Variable | Required | What |
|---|---|---|
| `PUBLIC_URL` | in production | Where people open the dashboard, e.g. `https://pockon.cubo.company`. Login cookies are made for it. |
| `DATABASE_URL` | in production | `postgres://user:password@host:5432/database` |
| `BETTER_AUTH_SECRET` | in production | Signs sessions. Make one with `openssl rand -base64 32`; keep it secret. |
| `SETUP_CODE` | in production | Asked for when the owner's account is made. Any text, e.g. `openssl rand -hex 6`. Unused once the owner exists. |
| `PORT` | no | Default 3000. |

See [`service/.env.example`](../service/.env.example).

## Deploying

The container is built from `service/` (`docker build -t pockon-service service/`). The server is bundled into one
file, so the image carries no `node_modules`. On Dokploy:

1. An application from this GitHub repository, branch `main`, build type Dockerfile, build path `/service`.
2. A Postgres database in the same project; its internal address goes into `DATABASE_URL`.
3. The four settings above, and the domain with HTTPS, container port 3000.
4. Automatic deploy on: every push to `main` rebuilds and restarts the service. A failed migration stops the start,
   so the old version keeps running.

The service trusts `X-Forwarded-For` to count login attempts per visitor: it must only be reachable through the proxy
(Traefik on Dokploy), as it is by default.
