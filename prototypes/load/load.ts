// Load generator: simulates N gadgets talking to a prototype.
// Usage: bun load.ts <url> <gadgets> <seconds> [first id] [file]: with a file, writes the raw samples to it
// (load-multi.ts merges several processes this way, so the generator does not become the bottleneck).
const [url = "ws://127.0.0.1:8101/gadget", nArg = "200", secArg = "120", firstArg = "0", rawFile = ""] = process.argv.slice(2)
const N = Number(nArg), SECONDS = Number(secArg), FIRST = Number(firstArg), TALK_EVERY_MS = 10_000, FRAMES = 25, FRAME_MS = 40

const toReply: number[] = [], toEnd: number[] = [], noticeLag: number[] = []
let failures = 0, connected = 0, talks = 0, replies = 0
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const audio = new Uint8Array(121).fill(9); audio[0] = 0x01

function gadget(i: number): Promise<void> {
  return new Promise(resolve => {
    const ws = new WebSocket(url)
    ws.binaryType = "arraybuffer"
    let endAt = 0, gotReply = false, stop = false
    ws.onopen = () => ws.send(JSON.stringify({ type: "hello", id: `g${FIRST + i}`, board: "sim", proto: 2 }))
    ws.onerror = () => { failures++ }
    ws.onclose = () => { stop = true; resolve() }
    ws.onmessage = ev => {
      if (typeof ev.data !== "string") return
      const m = JSON.parse(ev.data)
      if (m.type === "ready") { connected++; loop() }
      else if (m.type === "reply" && endAt) { toReply.push(performance.now() - endAt); gotReply = true }
      else if (m.type === "reply.end" && endAt) { toEnd.push(performance.now() - endAt); replies++; endAt = 0 }
      else if (m.type === "notice") noticeLag.push(Date.now() - m.sentAt)
    }
    async function loop() {
      await sleep(Math.random() * TALK_EVERY_MS)  // spreads the talks out
      const deadline = Date.now() + SECONDS * 1000
      while (!stop && Date.now() < deadline) {
        if (endAt && !gotReply) failures++  // the previous talk got no reply
        ws.send(JSON.stringify({ type: "talk.start", format: "opus" }))
        for (let f = 0; f < FRAMES && !stop; f++) { ws.send(audio); await sleep(FRAME_MS) }
        gotReply = false; endAt = performance.now(); talks++
        ws.send(JSON.stringify({ type: "talk.end" }))
        await sleep(TALK_EVERY_MS - FRAMES * FRAME_MS + (Math.random() - 0.5) * 2000)
      }
      await sleep(2500)  // lets the last reply arrive
      ws.close()
    }
  })
}

const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN }
const all: Promise<void>[] = []
for (let i = 0; i < N; i++) { all.push(gadget(i)); if (i % 50 === 49) await sleep(100) }
await Promise.all(all)
if (rawFile) {
  await Bun.write(rawFile, JSON.stringify({ connected, talks, replies, failures, toReply, toEnd, noticeLag }))
  process.exit(0)
}
const r = (a: number[]) => ({ p50: Math.round(pct(a, 0.5)), p95: Math.round(pct(a, 0.95)), p99: Math.round(pct(a, 0.99)), max: Math.round(Math.max(...a)) })
console.log(JSON.stringify({ url, gadgets: N, connected, talks, replies, failures,
  ms_to_reply: r(toReply), ms_to_reply_end: r(toEnd), ms_notice_lag: r(noticeLag), notices: noticeLag.length }))
