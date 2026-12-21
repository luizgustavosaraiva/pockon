// Splits the load across several generator processes and merges the samples. Usage: bun load-multi.ts <url> <gadgets> <seconds> <processes>
const [url, nArg, secArg, procArg = "8"] = process.argv.slice(2)
const N = Number(nArg), P = Number(procArg), per = Math.ceil(N / P)
const dir = `${import.meta.dir}/.samples`
await Bun.$`mkdir -p ${dir}`
const kids = Array.from({ length: P }, (_, k) => {
  const n = Math.min(per, N - k * per)
  return Bun.spawn(["bun", `${import.meta.dir}/load.ts`, url, String(n), secArg, String(k * per), `${dir}/${k}.json`], { stdout: "inherit", stderr: "inherit" })
})
await Promise.all(kids.map(k => k.exited))
const all = { connected: 0, talks: 0, replies: 0, failures: 0, toReply: [] as number[], toEnd: [] as number[], noticeLag: [] as number[] }
for (let k = 0; k < P; k++) {
  const d = await Bun.file(`${dir}/${k}.json`).json()
  for (const key of ["connected", "talks", "replies", "failures"] as const) all[key] += d[key]
  for (const key of ["toReply", "toEnd", "noticeLag"] as const) for (const v of d[key]) all[key].push(v)
}
const pct = (a: number[], p: number) => { a.sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN }
const r = (a: number[]) => ({ p50: Math.round(pct(a, 0.5)), p95: Math.round(pct(a, 0.95)), p99: Math.round(pct(a, 0.99)), max: Math.round(a[a.length - 1]) })
console.log(JSON.stringify({ url, gadgets: N, processes: P, connected: all.connected, talks: all.talks, replies: all.replies, failures: all.failures,
  ms_to_reply: r(all.toReply), ms_to_reply_end: r(all.toEnd), ms_notice_lag: r(all.noticeLag), notices: all.noticeLag.length }))
