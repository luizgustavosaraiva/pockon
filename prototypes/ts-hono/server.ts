// The TypeScript prototype with the Hono framework: same behavior as ../ts/server.ts, to measure the cost of the
// framework. Hono handles the routes (/gadget and an example API route); the WebSocket is still Bun's.
import { SQL } from "bun"
import { Hono } from "hono"
import { createBunWebSocket } from "@hono/bun"
import type { WSContext } from "hono/ws"

const db = new SQL(process.env.DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/pockit", { max: 10 })
const port = Number(process.env.PORT ?? 8103)
const STT_MS = 200, REPLY_FRAMES = 25, FRAME_MS = 40, NOTICE_EVERY_MS = 5000
const frame = new Uint8Array(121).fill(7)
frame[0] = 0x02

type Gadget = { id: string; talkBytes: number; talking: boolean; ws: WSContext }
const online = new Map<string, Gadget>()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const { upgradeWebSocket, websocket } = createBunWebSocket()

async function answer(g: Gadget, bytes: number) {
  await db`insert into utterances (gadget_id, bytes) values (${g.id}, ${bytes})`
  await sleep(STT_MS)
  if (g.ws.readyState !== 1) return
  g.ws.send(JSON.stringify({ type: "reply", text: "ok", audio: -1, format: "opus" }))
  for (let i = 0; i < REPLY_FRAMES; i++) {
    if (g.ws.readyState !== 1) return
    g.ws.send(frame)
    await sleep(FRAME_MS)
  }
  g.ws.send(JSON.stringify({ type: "reply.end" }))
}

const app = new Hono()
app.get("/", c => c.text("pockon proto ts-hono"))
app.get("/api/gadgets", c => c.json({ online: online.size }))
app.get("/gadget", upgradeWebSocket(() => {
  const g: Gadget = { id: "", talkBytes: 0, talking: false, ws: undefined as unknown as WSContext }
  return {
    onOpen(_e, ws) { g.ws = ws },
    async onMessage(ev, ws) {
      const data = ev.data
      if (typeof data !== "string") {
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : (data as Uint8Array)
        if (g.talking && bytes[0] === 0x01) g.talkBytes += bytes.length - 1
        return
      }
      const m = JSON.parse(data)
      if (m.type === "hello") {
        g.id = m.id
        await db`insert into gadgets (id, board, online, last_seen) values (${m.id}, ${m.board}, true, now())
                 on conflict (id) do update set online = true, last_seen = now()`
        online.set(m.id, g)
        ws.send(JSON.stringify({ type: "ready", proto: 2, listen: ["opus"], features: ["call", "notices"] }))
      } else if (m.type === "talk.start") {
        g.talking = true
        g.talkBytes = 0
      } else if (m.type === "talk.end") {
        g.talking = false
        answer(g, g.talkBytes).catch(e => console.error("answer", e))
      }
    },
    async onClose() {
      if (!g.id) return
      online.delete(g.id)
      await db`update gadgets set online = false, last_seen = now() where id = ${g.id}`
    },
  }
}))

Bun.serve({ port, fetch: app.fetch, websocket })

setInterval(async () => {
  const ids = [...online.keys()]
  if (!ids.length) return
  const sent = Date.now()
  await db`insert into notices (gadget_id, text) select unnest(${ids}::text[]), 'notice'`
  const text = JSON.stringify({ type: "notice", text: "notice", sentAt: sent })
  for (const g of online.values()) g.ws.send(text)
}, NOTICE_EVERY_MS)

console.log(`ts-hono listening on ${port}`)
