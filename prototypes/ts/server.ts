// Service prototype in TypeScript (Bun): same behavior as the Go prototype. See ../README.md.
import { SQL } from "bun"

const db = new SQL(process.env.DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/pockit", { max: 10 })
const port = Number(process.env.PORT ?? 8101)
const STT_MS = 200, REPLY_FRAMES = 25, FRAME_MS = 40, NOTICE_EVERY_MS = 5000
const frame = new Uint8Array(121).fill(7)
frame[0] = 0x02

type Gadget = { id: string; talkBytes: number; talking: boolean }
const online = new Map<string, import("bun").ServerWebSocket<Gadget>>()

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function answer(ws: import("bun").ServerWebSocket<Gadget>, bytes: number) {
  await db`insert into utterances (gadget_id, bytes) values (${ws.data.id}, ${bytes})`
  await sleep(STT_MS)
  if (ws.readyState !== 1) return
  ws.send(JSON.stringify({ type: "reply", text: "ok", audio: -1, format: "opus" }))
  for (let i = 0; i < REPLY_FRAMES; i++) {
    if (ws.readyState !== 1) return
    ws.send(frame)
    await sleep(FRAME_MS)
  }
  ws.send(JSON.stringify({ type: "reply.end" }))
}

Bun.serve<Gadget>({
  port,
  fetch(req, server) {
    if (new URL(req.url).pathname === "/gadget" && server.upgrade(req, { data: { id: "", talkBytes: 0, talking: false } })) return
    return new Response("pockon proto ts")
  },
  websocket: {
    async message(ws, msg) {
      if (typeof msg !== "string") {
        if (ws.data.talking && msg[0] === 0x01) ws.data.talkBytes += msg.length - 1
        return
      }
      const m = JSON.parse(msg)
      if (m.type === "hello") {
        ws.data.id = m.id
        await db`insert into gadgets (id, board, online, last_seen) values (${m.id}, ${m.board}, true, now())
                 on conflict (id) do update set online = true, last_seen = now()`
        online.set(m.id, ws)
        ws.send(JSON.stringify({ type: "ready", proto: 2, listen: ["opus"], features: ["call", "notices"] }))
      } else if (m.type === "talk.start") {
        ws.data.talking = true
        ws.data.talkBytes = 0
      } else if (m.type === "talk.end") {
        ws.data.talking = false
        answer(ws, ws.data.talkBytes).catch(e => console.error("answer", e))
      }
    },
    async close(ws) {
      if (!ws.data.id) return
      online.delete(ws.data.id)
      await db`update gadgets set online = false, last_seen = now() where id = ${ws.data.id}`
    },
  },
})

setInterval(async () => {
  const ids = [...online.keys()]
  if (!ids.length) return
  const sent = Date.now()
  await db`insert into notices (gadget_id, text) select unnest(${ids}::text[]), 'notice'`
  const text = JSON.stringify({ type: "notice", text: "notice", sentAt: sent })
  for (const ws of online.values()) ws.send(text)
}, NOTICE_EVERY_MS)

console.log(`ts listening on ${port}`)
