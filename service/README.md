# Pockon service

The server (Hono on Bun, better-auth, Drizzle on Postgres) and the dashboard (React, Vite, Tailwind, shadcn/ui) in
one container. How it is made, how to run, test and deploy it: [docs/service.md](../docs/service.md)
([Português](../docs/service.pt-BR.md)).

```sh
bun install
bun run dev:server   # http://localhost:3000
bun run dev:web      # http://localhost:5173
cd server && bun run test
```
