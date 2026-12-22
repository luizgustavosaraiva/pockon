// agentes.chat in the dashboard (docs/agentes-chat.md): connecting through the browser, picking who answers when the
// person holds to talk, and disconnecting. Served at /api/agentes-chat.
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { agentesChat } from "../db/schema";
import { changed } from "../voice/settings";
import { whyWords } from "../voice/words";
import { CALLBACK, call, disconnect, finish, linkOf, start } from "./link";

type Vars = { Variables: { user: Session["user"] | null } };
export const agentesChatApi = new Hono<Vars>();
const words = (error: string) => ({ error });
const callbackPath = CALLBACK.slice("/api/agentes-chat".length);

agentesChatApi.use("*", async (c, next) => {
  if (c.get("user")) return next();
  // Back from agentes.chat with the session gone: the dashboard, which asks to log in.
  if (c.req.path === CALLBACK) return c.redirect("/?agentes-chat=login");
  return c.json(words("Entre para continuar."), 401);
});

export type Agent = { id: string; name: string; role: string };
type Listed = { agents: { id: string; name: string; role: string | null; can_message: boolean }[]; next_cursor: string | null };

/** The agents this person may talk to. */
export async function agentsOf(userId: string): Promise<Agent[]> {
  const out: Agent[] = [];
  for (let cursor: string | null = null, page = 0; page < 5; page++) {
    const r: Listed = await call<Listed>(userId, "list_agents", { limit: 50, ...(cursor ? { cursor } : {}) });
    out.push(...r.agents.filter((a) => a.can_message).map((a) => ({ id: a.id, name: a.name, role: a.role ?? "" })));
    cursor = r.next_cursor;
    if (!cursor) break;
  }
  return out;
}

async function view(userId: string) {
  const r = await linkOf(userId);
  if (!r) return { connected: false as const };
  const about = { connected: true as const, address: r.baseUrl, decides: r.decides, agent: r.agentId ? { id: r.agentId, name: r.agentName } : null };
  if (!r.tokens) return { ...about, ended: true, agents: [] };
  try {
    return { ...about, ended: false, agents: await agentsOf(userId) };
  } catch (e) {
    const now = await linkOf(userId);
    return { ...about, ended: !now?.tokens, agents: [], problem: whyWords("pt-BR", e) };
  }
}

agentesChatApi.get("/", async (c) => c.json(await view(c.get("user")!.id)));

const Address = z.object({ address: z.string().trim().max(200).transform((a) => (/^https?:\/\//.test(a) ? a : `https://${a}`)).pipe(z.url({ protocol: /^https?$/ })) });

agentesChatApi.post("/connect", async (c) => {
  const body = Address.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Confira o endereço, por exemplo https://agentes.chat."), 400);
  try {
    return c.json({ url: await start(c.get("user")!.id, body.data.address) });
  } catch (e) {
    return c.json(words(whyWords("pt-BR", e)), 400);
  }
});

agentesChatApi.get(callbackPath, async (c) => {
  const { state = "", code = "", error, iss } = c.req.query();
  if (error) return c.redirect(`/?agentes-chat=${error === "access_denied" ? "denied" : "failed"}`);
  try {
    if (!(await finish(c.get("user")!.id, state, code, iss))) return c.redirect("/?agentes-chat=expired");
  } catch (e) {
    console.warn(`agentes.chat: ${(e as Error).message}`);
    return c.redirect("/?agentes-chat=failed");
  }
  changed(c.get("user")!.id);
  return c.redirect("/?agentes-chat=ok");
});

/** Picks who answers when the person holds to talk; null is Pockon's own assistant. False: no such agent. */
export async function pick(userId: string, id: string | null): Promise<boolean> {
  const agent = id === null ? null : (await agentsOf(userId)).find((a) => a.id === id);
  if (agent === undefined) return false;
  await db.update(agentesChat).set({ agentId: agent?.id ?? null, agentName: agent?.name ?? null, updatedAt: new Date() }).where(eq(agentesChat.userId, userId));
  changed(userId);
  return true;
}

agentesChatApi.patch("/", async (c) => {
  const body = z.object({ agent: z.string().max(64).nullable() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Escolha um agente."), 400);
  try {
    if (!(await pick(c.get("user")!.id, body.data.agent))) return c.json(words("Esse agente não existe mais, ou você não pode falar com ele."), 404);
  } catch (e) {
    return c.json(words(whyWords("pt-BR", e)), 400);
  }
  return c.json(await view(c.get("user")!.id));
});

agentesChatApi.delete("/", async (c) => {
  await disconnect(c.get("user")!.id);
  changed(c.get("user")!.id);
  return c.json({ connected: false });
});
