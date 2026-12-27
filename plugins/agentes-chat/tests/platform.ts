// What the tests of this plugin share: a model that says what the last words ask for, and a workspace with two agents that
// think with it, on an agentes.chat made for this (MODEL_ENDPOINTS_PRIVATE=true, OUTBOUND_ALLOW_HOSTS=localhost,
// OUTBOUND_ALLOW_CIDRS=127.0.0.1). Its first account is made here.
const tag = Date.now().toString(36);
const PHRASES = ["Your proposal of", "Como está o relatório", "me chame pelo gadget", "Pensa com calma", "Os clientes esperam muito", "O que falta para hoje", "Publica a versão", "Prepara o envio", "Marca a reunião", "Onde a equipe almoça", "Aumenta o orçamento do Dev"];

export const asked: { words: string; tools: string[]; recent: string }[] = []; // `recent`: the last things it was told
export let thinking: AbortSignal | undefined;
const model = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 60,
  async fetch(req) {
    if (new URL(req.url).pathname.endsWith("/models")) return Response.json({ data: [{ id: "stand-in" }] });
    const body = (await req.json()) as any;
    const last = body.messages.at(-1), words = JSON.stringify(last.content ?? "");
    const tools: string[] = (body.tools ?? []).map((t: any) => t.function.name);
    asked.push({ words, tools, recent: JSON.stringify(body.messages.slice(-4)) });
    // The last phrase of the person's words, not of what the platform tells beside them.
    const person = words.split("# This turn")[0]!, latest = Math.max(...PHRASES.map((p) => person.lastIndexOf(p)));
    const about = (p: string) => latest >= 0 && person.lastIndexOf(p) === latest;
    let say = "Certo.", use: null | { name: string; input: unknown } = null;
    if (about("Your proposal of")) say = "Vital já está na equipe.";
    else if (/^"Decided by/.test(words)) say = "Enviei o relatório.";
    else if (last.role === "tool") say = "Está com você.";
    else if (about("Como está o relatório")) await Bun.sleep(2500), (say = "O relatório está **pronto**. As vendas subiram 12% e o melhor dia foi sábado. 🎉");
    else if (about("me chame pelo gadget")) use = { name: "call_me_on_pockon", input: { on: true } };
    else if (about("Pensa com calma")) {
      thinking = req.signal; // it never comes to an end by itself
      await new Promise((done) => (req.signal.addEventListener("abort", done), setTimeout(done, 40_000)));
    } else if (about("Os clientes esperam muito"))
      use = { name: "propose_agent", input: { name: "Vital", handle: `vital-${tag}`, role: "Atendimento", instructions: "Responde as dúvidas dos clientes e avisa quando alguém reclama.", channels: ["general"], also_new: true, first_task: "Responde as mensagens de hoje.", why: "Os clientes esperam muito." } };
    else if (about("O que falta para hoje"))
      use = { name: "request_approval", input: { summary: "Enviar o relatório?", details: `Vai para a equipe de vendas, hoje, às 9h. Pedido ${tag}.`, why: "A equipe de vendas espera o relatório de hoje e ele sai no nome da loja." } };
    else if (about("Publica a versão"))
      use = { name: "ask_user", input: { question: "Publico a versão nova hoje?", choices: ["Sim", "Agora não"], why: "Os testes passaram e a loja fecha às 18h: depois disso só amanhã." } };
    else if (about("Prepara o envio"))
      use = { name: "ask_choices", input: { title: "Envio", questions: [
        { question: "Qual versão vai?", options: [{ label: "A 2.4, já testada", recommended: true }, { label: "A 2.5, com Pix" }, { label: "Nenhuma" }] },
        { question: "Que nome dou à campanha?", options: [{ label: "Natal" }, { label: "Verão" }] },
      ] } };
    else if (about("Marca a reunião")) {
      const day = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
      use = { name: "propose_event", input: { title: "Reunião de vendas", start: `${day}T15:00:00Z`, end: `${day}T16:00:00Z` } };
    } else if (about("Onde a equipe almoça")) use = { name: "start_poll", input: { question: "Onde almoçamos?", options: ["No centro", "Na praia", "Aqui mesmo"], closes_in_hours: 2 } };
    else if (about("Aumenta o orçamento do Dev")) use = { name: "propose_settings_change", input: { changes: [{ agent: `@dev-${tag}`, budget_usd: 80 }], reason: "Você pediu." } };
    else if (tools.length === 1 && !words.includes("Dev")) use = { name: tools[0]!, input: {} }; // the check of a new endpoint
    // Few tools are at hand: the others go through one.
    if (use && !tools.includes(use.name) && tools.includes("use_tool")) use = { name: "use_tool", input: { tool: use.name, arguments: use.input } };
    const id = `chatcmpl-${asked.length}`, usage = { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 };
    const calls = use && [{ index: 0, id: `call_${asked.length}`, type: "function", function: { name: use.name, arguments: JSON.stringify(use.input) } }];
    const message = use ? { role: "assistant", content: null, tool_calls: calls } : { role: "assistant", content: say };
    const finish_reason = use ? "tool_calls" : "stop";
    if (!body.stream) return Response.json({ id, object: "chat.completion", created: 1, model: "stand-in", choices: [{ index: 0, message, finish_reason }], usage });
    const chunk = (delta: unknown, end: string | null = null) => ({ id, object: "chat.completion.chunk", created: 1, model: "stand-in", choices: [{ index: 0, delta, finish_reason: end }] });
    const list = [chunk(message), { ...chunk({}, finish_reason), usage }];
    return new Response(`${list.map((x) => `data: ${JSON.stringify(x)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  },
});

export async function until<T>(what: string, get: () => Promise<T> | T, ok: (v: T) => unknown, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  let last: T | undefined;
  while (Date.now() < end) {
    try {
      if (await ok((last = await get()))) return last;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error(`waited for ${what}; last: ${JSON.stringify(last)?.slice(0, 600)}`);
}
/** Someone's browser at `site`: it keeps the cookies. */
export function browser(site: string) {
  const jar = new Map<string, string>();
  return async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const url = path.startsWith("http") ? path : site + path;
    const raw = body instanceof ArrayBuffer;
    const res = await fetch(url, { method, redirect: "manual", body: body === undefined ? undefined : raw ? body : JSON.stringify(body), headers: { origin: site, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(raw ? {} : { "content-type": "application/json" }) } });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";"), i = pair!.indexOf("=");
      jar.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, location: res.headers.get("location") ?? "" };
  };
}
export function must<T extends { status: number; data: any }>(what: string, r: T): T {
  if (r.status >= 400) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 600)}`);
  return r;
}

/** The workspace: its person's browser, a token of theirs for the platform's own tools, and Lodi. */
export async function workspace(at: string) {
  const person = browser(at);
  const login = { email: "live@example.com", password: "a-long-password-for-tests-1" };
  const up = await person("/api/auth/sign-up/email", { ...login, name: "Luana" });
  if (up.status !== 200) must("sign in", await person("/api/auth/sign-in/email", login));
  const org = must("workspace", await person("/api/app/organizations", { name: "Loja", context: "Uma loja." })).data.organization.id;
  const key = must("model", await person(`/api/app/organizations/${org}/credentials`, { provider: "custom", label: "Stand-in", apiKey: "stand-in-key-123", endpoint: { style: "openai", baseURL: `http://127.0.0.1:${model.port}/v1`, models: [{ id: "stand-in", prices: { input: 0, output: 0 } }] } })).data;
  if (key.checks[0].check !== "ok") throw new Error(JSON.stringify(key.checks));
  const models = (await person(`/api/app/organizations/${org}/models`)).data.models as any[];
  // What a run before left there: its model is gone, and an open request holds the ones after it.
  const agents = `/api/app/organizations/${org}/agents`;
  const left = must("agents", await person(agents)).data;
  for (const a of (left.agents ?? left) as any[]) if (!a.builtin) must("archive", await person(`${agents}/${a.id}`, undefined, "DELETE"));
  const open = must("requests", await person(`/api/app/organizations/${org}/approvals?status=pending`)).data;
  for (const a of (open.approvals ?? open.items ?? open) as any[]) if (a.status === "pending") must("refuse", await person(`/api/app/organizations/${org}/approvals/${a.id}/refuse`, {}));
  const think = { model: models.find((m) => m.id.includes(key.id)).id, credentialId: key.id };
  must("agent", await person(agents, { name: "Dev", handle: `dev-${tag}`, role: "Programa", ...think, monthlyBudgetUsd: 50 }));
  // The first one is the workspace's own, which comes with it: it thinks with the same stand-in.
  const all = must("agents", await person(agents)).data, lodi = ((all.agents ?? all) as any[]).find((a) => a.name === "Lodi");
  
  must("Lodi's model", await person(`${agents}/${lodi.id}`, { ...think, approvalsLevel: "always", appearance: null }, "PATCH"));

  const apps = `/api/app/organizations/${org}/apps`, had = must("connections", await person(apps)).data;
  for (const g of had.apps as any[]) must("disconnect", await person(`${apps}/${g.id}`, undefined, "DELETE"));
  for (const t of had.tokens as any[]) must("revoke", await person(`/api/app/organizations/${org}/tokens/${t.id}`, undefined, "DELETE")); // it keeps ten
  const { secret } = must("token", await person(`/api/app/organizations/${org}/tokens`, { name: `Test ${tag}`, access: "manage", expiresInDays: 30 })).data;
  const tool = async (name: string, args: unknown = {}) => {
    const r = await fetch(`${at}/mcp`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
    const { result } = (await r.json()) as any;
    if (!result || result.isError) throw new Error(`${name}: ${JSON.stringify(result ?? r.status).slice(0, 300)}`);
    return result.structuredContent;
  };
  // A work left there would hold the ones after it.
  for (const t of (await tool("list_recent_tasks", { scope: "working" })).tasks) await tool("agent_lifecycle", { action: "stop_run", run_id: t.run_id }).catch(() => {}); // one that ends meanwhile
  // An event, a vote or a proposal of a run before would be taken for this one's.
  for (const p of (await tool("read_workspace", { what: "calendar", to: new Date(Date.now() + 60 * 86400_000).toISOString() })).calendar.proposals) if (p.status === "pending") await tool("work", { action: "event_dismiss", fields: { id: p.id } });
  return { person, org, lodi: lodi.id as string, dev: `dev-${tag}`, agents, tool };
}
