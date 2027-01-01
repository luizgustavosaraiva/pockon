# Service and dashboard

**English** · [Português](service.pt-BR.md)

The Pockon service is what a gadget talks to over the internet, and the dashboard where its owner sees and manages
it. It lives in [`service/`](../service/), in this same repository, and ships as one container.

The dashboard switches between English, Brazilian Portuguese and French in the account menu, under **My account**, and at sign-in. See [Languages](languages.md#dashboard).

## What it does today

- **A menu at the side**, which folds (Ctrl+B): Devices, Plugins, Agents, [Brain](brain.md), [Recordings](recorder.md) and AI; for developers, MCP, API and Records.
- **Records:** every call to the [API](api.md) and the [MCP server](mcp.md), who made it, how it went and how long it took
  (`GET /api/calls?before=&via=&failed=1`). What was written is never in it. Kept for 30 days, at most 5,000 calls.
- **My account:** name, e-mail and password, and leaving the other browsers. A new e-mail asks for the password.
- **Login:** e-mail and password. On a new Pockon the first visit makes the **owner's account**, which asks for the
  **setup code** (`SETUP_CODE`), so whoever finds a new Pockon on the internet first can't take it. After it, nobody
  else can make an account (a self-hosted Pockon belongs to one person; inviting others comes later). Sessions last 30 days.
- **Gadgets:** the dashboard lists the owner's gadgets with battery, Wi-Fi, version and whether they are online, and
  adds, renames and removes them.
- **Find the gadget:** a button in the dashboard makes the gadget ring at full volume until someone finds it
  (see below).

- **AI:** a model, who transcribes (your own server does, from the start) and, if you like, a voice, each with its own key, and a test.
  See [Voice](voice.md).
- **Updates:** the service reads the project's latest release on GitHub and offers it to each gadget; the dashboard
  shows the new version with an **Update** button. See [Updates over the internet](updates.md).

## Linking a gadget

1. The gadget **registers itself** the first time it is on the internet: `POST /api/device/register` gives it a
   token, which it keeps (the service keeps only its hash).
2. On the gadget, **Settings › Dashboard** shows a **QR code and six numbers**, as a TV does. The code works for 10 minutes; the gadget
   gets a new one when less than a minute is left, and each time that screen opens.
3. The QR code opens `<dashboard>/g/<code>` on the phone. After the login, the page shows which board is waiting and the numbers, and
   **Ligar à minha conta** links it. Nothing is linked without that tap, so a link that somebody sent does nothing by itself.
   **Add gadget** takes the same numbers typed. The gadget learns it has an owner within 5 seconds.

The page asks `POST /api/devices/pair/look {"code"}`, which answers `{"board"}`, and links with `POST /api/devices/pair {"code", "name"?}`.

A wrong code is refused in words; ten wrong codes in 10 minutes block more tries for a while, so a code can't be
guessed. **Remove from account** frees the gadget: it keeps working and shows a new code when asked.

### The gadget's API

| Call | Body | Answer |
|---|---|---|
| `POST /api/device/register` | `{"board", "version", "model"?, "language"?}` | `201 {"id", "token", "statusEvery"}` |
| `POST /api/device/status` with `Authorization: Bearer <token>` | `{"version", "language"?, "battery", "charging", "ssid", "rssi", "ip", "wantCode", "wait"?, "ringing"?, "found"?, "talks"?, "event"?, "works"?, "stop"?, "order"?}` | `{"paired", "owner"?, "name"?, "code"?, "codeExpiresIn"?, "find"?, "voice"?, "event"?, "works"?, "order"?, "statusEvery"}` |
| `POST /api/device/plugin/<id>` with the same token | what the plugin sends, up to 2048 bytes | its platform's answer, or why not in words: see [Connecting a platform](connecting-a-platform.md) |
| `POST /api/device/read?id=<notice>` with the same token | | the whole result of a work, as a talk answers |
| `POST /api/device/day` with the same token | | the owner's agenda, lists and notes, a line for each and a tab between its parts; `day` in the status has their tag, and what was done there |
| `POST /api/device/read?note=<id>` with the same token | | a note, as a talk answers |
| `POST /api/device/talk` with the same token | the person's voice | the answer, written and spoken: see [Voice](voice.md#how-it-works) |
| `POST /api/device/hear` with the same token | the person's voice, for a plugin | only the words: no brain runs |
| `POST /api/device/say` with the same token; `?as=plugin/who` for one of those who speak | a text, up to 1500 characters | it spoken, as a talk's answer |

`wait` (up to 25 seconds) holds the answer until there is news. `ringing` is the find request the gadget rings for,
so a waiting request answers only when that changes. `found: {"id", "how"}` tells that someone stopped it on the
gadget (`how`: `touch`, `button` or `timeout`). `find: {"id", "by"}` asks it to ring. `event` is the last event of a platform
that a plugin took, or `""`; the answer brings the next one, `{"id", "plugin", "data"}`. A firmware that does not send it gets none.

`works` is the tag of the works the gadget shows, or `""`; the answer brings `{"tag", "list": [{"id", "title", "doing"}]}`, and `stop` is
the one the person stopped. `order` in the answer is something the [brain](brain.md#on-the-gadget) asks for: `{"id", "do": "volume" or
"brightness", "to" or "by"}`, `{"id", "do": "timer", "stopwatch" or "pomodoro", "act": "look", "start", "pause", "resume" or "stop",
"seconds"?}` or `{"id", "do": "open", "app"}`. The gadget does it once and tells in `order: {"id", "ok", "now"?, "state"?}`.
In a notice, `quiet` asks for no sound and no light, and `whole` says that there is more to read.

The gadget sends its status every `statusEvery` seconds (60), every 5 seconds while the Painel screen is open, and
asks for a code (`wantCode`) only on that screen. A `401` means the service no longer knows it: it registers again.
A gadget with an owner keeps a request waiting instead (see [Finding a gadget](#finding-a-gadget)). A gadget not
heard from for 2.5 minutes shows offline. The service's address is built into the firmware
(`SERVICE_URL`, empty in what is released, for each person has a dashboard of their own: decision 138); the field "Endereço do painel" on the
[setup page](setup-page.md#the-dashboards-address) replaces it (NVS `pockon`/`server`).

## Finding a gadget

**Ring to find** on a gadget's card makes it ring, loud and at full volume even when muted, in about a second. Its
screen opens over anything and says who is looking for it and how to stop. It stops on any of these, and the
dashboard says which:

| How | The dashboard shows |
|---|---|
| A touch on the screen | Someone touched the gadget's screen |
| A button | Someone pressed a gadget's button |
| **Stop** in the dashboard | You stopped it from the dashboard |
| 2 minutes | It rang for 2 minutes and stopped on its own |

An offline gadget can't be rung, and the dashboard says why: a request it never heard would make it ring at a
surprise moment later. A request nobody heard stops counting after 2.5 minutes.

**How it arrives at once.** A gadget with an owner keeps one status request open at the service (`"wait": 20`): the
service answers when there is news, or after 20 seconds with nothing new. So the dashboard reaches the gadget within
a second, with no socket kept open by hand and no polling every second. While ringing, the gadget asks every 2
seconds instead, so a stop on either side shows on the other within 2 seconds. The waiting requests live in the
service's memory: the service runs as one process (more than one would need a shared signal, such as Postgres
`LISTEN`/`NOTIFY`).

| Call (dashboard, with a session) | Answer |
|---|---|
| `POST /api/devices/:id/find` | `{"device"}` with `find: {"ringing": true, "since"}`; `409 OFFLINE` when offline |
| `DELETE /api/devices/:id/find` | `{"device"}` with `find: {"ringing": false, "endedHow": "dashboard", "endedAt"}` |

## Plugins

What each step is for is in [Plugins](plugins.md#installing-from-the-dashboard). A status answer may bring one thing to do:
`"plugin": {"id", "do": "install", "plugin", "name", "size", "sha256", "allowed"}`, or `"do": "remove"`. It comes again until
the gadget says how it went, so a restart in the middle loses nothing.

| Call (gadget, with its token) | What it does |
|---|---|
| `POST /api/device/plugins` | The plugins it has, the free room, the chip and the API's version, whenever that changes. With `"done": {"id", "ok", "why"?}` after something asked |
| `GET /api/device/plugins/:id` | The package of something it was asked to install; any other is a 404 |

| Call (dashboard, with a session) | What it does |
|---|---|
| `GET /api/plugins` | The packages known, and each gadget's plugins and requests. The calls below answer the same |
| `POST /api/plugins` (the file) | Adds a package of one's own, or its new version; `400 NOT_A_PACKAGE`, `413 TOO_BIG` |
| `POST /api/plugins/link` `{"link"}` | Adds the plugins of a GitHub repository's release; `400 BAD_LINK` says why not |
| `DELETE /api/plugins/:id` | Takes one's own package out of the dashboard; gadgets keep it |
| `POST /api/plugins/:id/install` `{"gadgets": [ids]}` | Asks for it; `409 DOES_NOT_FIT` says why it can't go there |
| `PUT /api/plugins/settings/:plugin` `{"server"}` | The person's own server of the plugin's platform, when the package allows it; empty goes back to the package's |
| `GET /api/plugins/:id/pictures/:name` | A picture that the store shows, from inside the package. It never goes to a gadget |
| `DELETE /api/plugins/on/:gadget/:plugin` | Asks the gadget to remove it |
| `DELETE /api/plugins/jobs/:gadget/:plugin` | Gives up a request, or dismisses one that failed |

The packages come from two places, and each plugin shows once, in its newest version:

- **The store**, the `store` release of the repository in `RELEASES_API`, read every `RELEASES_EVERY_S`
  ([how it is filled](publishing-a-plugin.md#option-1-the-store)). `/api/health` says how many it has and what went wrong, and if the agent's computer answers (`computer`: `ok`, `silent`, `key` when the two keys differ, or `null` without one).
- [`service/server/library`](../service/server/library), which comes with the service and works without GitHub.

## How it is made

| Part | What | Where |
|---|---|---|
| `service/server` | [Hono](https://hono.dev) on [Bun](https://bun.sh): the API, the login ([better-auth](https://better-auth.com)) and the database ([Drizzle ORM](https://orm.drizzle.team) on Postgres, through Bun's own Postgres driver) | one process |
| `service/web` | The dashboard: React, [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com), [React Router](https://reactrouter.com) (`src/router.tsx`) and [TanStack Query](https://tanstack.com/query) (`src/lib/queries.ts`) | built to files the server hands out |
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
would be cut by the corners), 40 px buttons and 44 px fields. Add new components with
`bunx shadcn@latest add <name>` **without `--overwrite`**: it would undo these changes in the files already there. Titles are in Pockon Pixel, text in Inter.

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

**Tests:** `cd service/server && bun run test`. They run against a real Postgres, four files at a
time, each in a database made again from nothing (`TEST_DATABASE_URL` picks the server). They cover the owner's first account, the refusal of
a second one, the setup code, a short and a wrong password, signing out and in again, and the routes. CI also checks the types, that
the migrations match the schema, that the design files are current, and builds the container.

**The dashboard's tests:** `cd service/web && bun test`. They open the real screens in a page made of code and go
through the whole menu.

**Changing the database:** edit `server/src/db/schema.ts`, run `bun run db:generate` in `service/server` and commit
the new file in `server/drizzle/`. The server applies pending migrations when it starts.

## Settings

| Variable | Required | What |
|---|---|---|
| `PUBLIC_URL` | in production | Where people open the dashboard, e.g. `https://pockon.cubo.company`. Login cookies are made for it. |
| `DATABASE_URL` | in production | `postgres://user:password@host:5432/database`. The password may come apart, in `DATABASE_PASSWORD` |
| `BETTER_AUTH_SECRET` | in production | Signs sessions and encrypts the [AI](voice.md) keys. Make one with `openssl rand -base64 32`; keep it secret, and the same. |
| `COMPUTER_KEY`, `COMPUTER_URL` | no | The [agent's computer](computer.md): the key it shares with the service (or the file `/run/secrets/computer_key`), and where its door answers. Without the key the agent has no files nor commands |
| `SETUP_CODE` | in production | Asked for when the owner's account is made. Any text, e.g. `openssl rand -hex 8`. Unused once the owner exists. |
| `PORT` | no | Default 3000. |
| `LIBRARY_DIR` | no | The plugins that come with the service. The container sets it. |
| `PLANS_DIR` | no | Where the [AI plans](ai-plans.md) keep their sign-in. The container sets `/data/plans`: mount a volume at `/data`. |
| `RELEASES_API` | no | Where releases are read: a GitHub repository's API address. Default this project's. |
| `RELEASES_EVERY_S` | no | How often, in seconds. Default 600. |
| `INCLUDED_…` | no | What comes ready for whoever uses this Pockon, with keys of yours: [the list](voice.md#included-for-everyone). |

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
