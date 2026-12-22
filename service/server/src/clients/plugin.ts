// The service's half of the gadget's agentes.chat plugin (plugins/agentes-chat/main.c), in lines of text: who answers
// when the person holds to talk, and changing it.
import { count, eq } from "drizzle-orm";
import { db } from "../db";
import { agentesChatTask } from "../db/schema";
import { forGadget } from "../messages";
import { whyWords } from "../voice/words";
import { LinkError, linkOf } from "./link";
import { agentsOf, pick } from "./routes";

const MAX = 4000; // the gadget takes 4096 bytes
const field = (s: string, max: number) => forGadget(s).replace(/\s+/g, " ").slice(0, max).trim();

export async function agentesChatPlugin(userId: string, language: string, asked: string): Promise<string> {
  const [what, id = ""] = asked.split("\t");
  const link = await linkOf(userId);
  if (!link) return "off";
  if (!link.tokens) return "ended";
  try {
    if (what === "pick") await pick(userId, id || null); // one that is gone changes nothing: the list says who answers
    const [agents, now, [tasks]] = await Promise.all([
      agentsOf(userId),
      linkOf(userId),
      db.select({ n: count() }).from(agentesChatTask).where(eq(agentesChatTask.userId, userId)),
    ]);
    // The one that answers comes first, so a long list never leaves it out.
    agents.sort((a, b) => Number(b.id === now?.agentId) - Number(a.id === now?.agentId));
    let out = `ok\t${Math.min(tasks?.n ?? 0, 9)}`;
    for (const a of agents) {
      const line = `\n${a.id === now?.agentId ? 1 : 0}\t${a.id}\t${field(a.name, 40) || "?"}\t${field(a.role, 60)}`;
      if (Buffer.byteLength(out + line) > MAX) break;
      out += line;
    }
    return out;
  } catch (e) {
    if (e instanceof LinkError && e.reason === "ended") return "ended";
    return `error\t${forGadget(whyWords(language, e))}`;
  }
}
