# Service prototypes (phase 2)

Two servers with the same behavior, one in TypeScript with Bun and the other in Go, and a load generator that
simulates gadgets. They only serve to choose the service language; nothing here becomes production code.

Behavior of both servers (WebSocket at `/gadget`, Postgres):

- `hello` → records the gadget as online and replies `ready`.
- Talk: `talk.start`, binary `0x01` frames (40 ms of Opus), `talk.end` → records the talk in the database, waits
  200 ms (in place of transcription and the agent), sends `reply` and 25 `0x02` frames every 40 ms (1 s of speech),
  and `reply.end`.
- Every 5 s, a notice to all connected gadgets (recorded in the database, one per gadget), with the send time.
- On close, marks the gadget as offline.

The generator (`load/`) opens N gadgets, each one talks every ~10 s, and measures: time from `talk.end` to `reply`
(the minimum is 200 ms), to `reply.end` (minimum ~1.2 s), notice lag, and failures. The server is measured from the
outside (memory and CPU in /proc).

Run: see `run.sh`. The servers and the scripts expect a local Postgres on port 55432 (user `postgres`, password
`proto`, database `pockit`; the servers take another one in `DATABASE_URL`). A throwaway one with Docker:

```
docker run -d --name pockon-proto-pg -e POSTGRES_PASSWORD=proto -e POSTGRES_DB=pockit -p 127.0.0.1:55432:5432 postgres:18
```

Then create the tables with `schema.sql` (the command is at the top of the file).
